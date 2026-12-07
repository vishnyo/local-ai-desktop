import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Chat } from '../../../shared/chat'
import { renderApp } from '../test-render'

async function sendMessage(text: string) {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Message' }), text)
  await user.click(screen.getByRole('button', { name: 'Send' }))
  return user
}

const savedChat = (id: string, title: string, updatedAt: number, answer: string): Chat => ({
  schemaVersion: 1,
  id,
  title,
  createdAt: 1,
  updatedAt,
  messages: [
    { id: `${id}-u`, role: 'user', text: title, createdAt: 1, status: 'complete' },
    { id: `${id}-a`, role: 'assistant', text: answer, createdAt: 1, status: 'complete' }
  ]
})

describe('chat window', () => {
  it('streams an answer, then Stop keeps the partial text and marks it stopped', async () => {
    const fake = renderApp()
    const user = await sendMessage('Tell me a story')
    const { request, onEvent } = fake.last()
    expect(request.turns).toEqual([{ role: 'user', text: 'Tell me a story' }])
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')

    act(() => {
      onEvent({ type: 'chunk', id: request.id, text: 'Once ' })
      onEvent({ type: 'chunk', id: request.id, text: 'upon' })
    })
    await waitFor(() => expect(screen.getByText('Once upon')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(fake.api.llm.abort).toHaveBeenCalledWith(request.id)
    expect(screen.getByRole('button', { name: 'Stopping…' })).toBeDisabled()

    act(() =>
      onEvent({
        type: 'done',
        id: request.id,
        reason: 'stopped',
        text: 'Once upon',
        stats: { tokens: 2, ms: 10 }
      })
    )
    expect(screen.getByText('Once upon')).toBeInTheDocument()
    expect(screen.getByText('Stopped')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('shows "(stopped)" when Stop came before the first word', async () => {
    const fake = renderApp()
    await sendMessage('Hi')
    const { request, onEvent } = fake.last()
    act(() =>
      onEvent({
        type: 'done',
        id: request.id,
        reason: 'stopped',
        text: '',
        stats: { tokens: 0, ms: 1 }
      })
    )
    expect(screen.getByText('(stopped)')).toBeInTheDocument()
  })

  it('shows an error when the model process crashes mid-answer, and Send waits for Restart', async () => {
    const fake = renderApp()
    await sendMessage('Hi')
    act(() => fake.setStatus({ state: 'crashed', message: 'exit code 9' }))
    expect(screen.getByText('Error: exit code 9')).toBeInTheDocument()
    expect(screen.getByText(/The model process stopped/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('lists saved chats newest first and opens one', async () => {
    renderApp(undefined, [
      savedChat('a', 'Older chat', 1, 'Old answer'),
      savedChat('b', 'Newer chat', 2, 'New answer')
    ])
    const nav = await screen.findByRole('navigation', { name: 'Chats' })
    const titles = within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter((t) => t !== 'New chat' && t !== '×')
    expect(titles).toEqual(['Newer chat', 'Older chat'])
    expect(screen.getByText('New answer')).toBeInTheDocument()

    await userEvent.click(within(nav).getByRole('button', { name: 'Older chat' }))
    expect(screen.getByText('Old answer')).toBeInTheDocument()
    expect(screen.queryByText('New answer')).not.toBeInTheDocument()
  })

  it('keeps streaming into the first chat after switching to a new one', async () => {
    const fake = renderApp()
    await sendMessage('First question')
    const { request, onEvent } = fake.last()

    await userEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(screen.getByText('Another chat is still answering.')).toBeInTheDocument()
    act(() => onEvent({ type: 'chunk', id: request.id, text: 'Answer to the first' }))
    expect(screen.queryByText('Answer to the first')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'First question' }))
    await waitFor(() => expect(screen.getByText('Answer to the first')).toBeInTheDocument())
  })

  it('deletes a chat, but not the one that is answering', async () => {
    const fake = renderApp(undefined, [savedChat('a', 'Old chat', 1, 'Old answer')])
    await screen.findByText('Old answer')
    await userEvent.click(screen.getByRole('button', { name: 'New chat' }))
    await sendMessage('Busy one')

    expect(screen.getByRole('button', { name: 'Delete chat Busy one' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete chat Old chat' }))
    expect(screen.queryByRole('button', { name: 'Old chat' })).not.toBeInTheDocument()
    await waitFor(() => expect(fake.api.chats.remove).toHaveBeenCalledWith('a'))
  })
})

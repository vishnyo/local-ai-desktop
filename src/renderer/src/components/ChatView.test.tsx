import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { installFakeApi } from '../test-api'
import { ChatView } from './ChatView'

const ready = { state: 'ready', modelPath: 'fake' } as const

async function sendMessage(text: string) {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Message' }), text)
  await user.click(screen.getByRole('button', { name: 'Send' }))
  return user
}

describe('ChatView', () => {
  it('sends the conversation to the model and streams the answer', async () => {
    const fake = installFakeApi()
    render(<ChatView status={ready} />)
    await sendMessage('Hi')

    const { request, onEvent } = fake.last()
    expect(request).toMatchObject({
      chatId: 'scratch',
      turns: [{ role: 'user', text: 'Hi' }],
      params: { temperature: 0.7, maxTokens: 1024 }
    })
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('')

    act(() => {
      onEvent({ type: 'chunk', id: request.id, text: 'Hel' })
      onEvent({ type: 'chunk', id: request.id, text: 'lo' })
    })
    await waitFor(() => expect(screen.getByText('Hello')).toBeInTheDocument())

    act(() =>
      onEvent({
        type: 'done',
        id: request.id,
        reason: 'finished',
        text: 'Hello!',
        stats: { tokens: 2, ms: 10 }
      })
    )
    expect(screen.getByText('Hello!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('Stop aborts the request and keeps the partial answer', async () => {
    const fake = installFakeApi()
    render(<ChatView status={ready} />)
    const user = await sendMessage('Tell me a story')
    const { request, onEvent } = fake.last()

    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(fake.api.llm.abort).toHaveBeenCalledWith(request.id)

    act(() =>
      onEvent({
        type: 'done',
        id: request.id,
        reason: 'stopped',
        text: 'Once',
        stats: { tokens: 1, ms: 5 }
      })
    )
    expect(screen.getByText('Once')).toBeInTheDocument()
    expect(screen.getByText('Stopped')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('sends earlier turns as history, without empty or failed answers', async () => {
    const fake = installFakeApi()
    render(<ChatView status={ready} />)
    await sendMessage('One')
    const first = fake.last()
    act(() =>
      first.onEvent({
        type: 'done',
        id: first.request.id,
        reason: 'stopped',
        text: '',
        stats: { tokens: 0, ms: 1 }
      })
    )
    await sendMessage('Two')
    const second = fake.last()
    act(() =>
      second.onEvent({
        type: 'error',
        id: second.request.id,
        code: 'generation-failed',
        message: 'boom'
      })
    )
    expect(screen.getByText('Error: boom')).toBeInTheDocument()
    await sendMessage('Three')
    expect(fake.last().request.turns).toEqual([
      { role: 'user', text: 'One' },
      { role: 'user', text: 'Two' },
      { role: 'user', text: 'Three' }
    ])
  })
})

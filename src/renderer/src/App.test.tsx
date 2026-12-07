import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderApp } from './test-render'

describe('App status bar', () => {
  it('shows the model status and runtime versions from the preload API', () => {
    renderApp({ state: 'ready', modelPath: 'fake' })
    expect(screen.getByRole('status')).toHaveTextContent('Model ready · fake')
    expect(screen.getByText(/Electron 45\.6\.1/)).toBeInTheDocument()
  })

  it('explains how to start with the fake engine when no model is ready', () => {
    renderApp({ state: 'none' })
    expect(screen.getByRole('status')).toHaveTextContent('No model')
    expect(screen.getByText(/LLM_MODEL_PATH=/)).toBeInTheDocument()
    expect(screen.getByText('No model is ready yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('shows only the file name of the model', () => {
    renderApp({ state: 'ready', modelPath: '/Users/me/models/SmolLM2-135M.gguf' })
    expect(screen.getByRole('status')).toHaveTextContent('Model ready · SmolLM2-135M.gguf')
  })

  it('offers Restart after a crash and calls the preload API', async () => {
    const fake = renderApp({ state: 'crashed', modelPath: 'm.gguf', message: 'exit code 9' })
    expect(screen.getByRole('status')).toHaveTextContent('Model process crashed')
    await userEvent.click(screen.getByRole('button', { name: 'Restart' }))
    expect(fake.api.model.restart).toHaveBeenCalledOnce()
  })

  it('does not offer Restart while the model is ready', () => {
    renderApp({ state: 'ready', modelPath: 'm.gguf' })
    expect(screen.queryByRole('button', { name: 'Restart' })).not.toBeInTheDocument()
  })

  it('shows the speed of the last answer', async () => {
    const fake = renderApp()
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hi{Enter}')
    const { request, onEvent } = fake.last()
    act(() =>
      onEvent({
        type: 'done',
        id: request.id,
        reason: 'finished',
        text: 'Hello',
        stats: { tokens: 20, ms: 500 }
      })
    )
    expect(screen.getByText('40.0 tokens/s · 20 tokens')).toBeInTheDocument()
  })
})

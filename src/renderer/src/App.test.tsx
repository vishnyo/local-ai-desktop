import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { App } from './App'
import { installFakeApi } from './test-api'

describe('App', () => {
  it('shows the model status and runtime versions from the preload API', () => {
    installFakeApi({ state: 'ready', modelPath: 'fake' })
    render(<App />)
    expect(screen.getByRole('status')).toHaveTextContent('Model ready · fake')
    expect(screen.getByText(/Electron 45\.6\.1/)).toBeInTheDocument()
  })

  it('explains how to start with the fake engine when no model is ready', () => {
    installFakeApi({ state: 'none' })
    render(<App />)
    expect(screen.getByRole('status')).toHaveTextContent('No model')
    expect(screen.getByText(/LLM_MODEL_PATH=/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('shows only the file name of the model', () => {
    installFakeApi({ state: 'ready', modelPath: '/Users/me/models/SmolLM2-135M.gguf' })
    render(<App />)
    expect(screen.getByRole('status')).toHaveTextContent('Model ready · SmolLM2-135M.gguf')
  })

  it('offers Restart after a crash and calls the preload API', async () => {
    const fake = installFakeApi({ state: 'crashed', modelPath: 'm.gguf', message: 'exit code 9' })
    render(<App />)
    expect(screen.getByRole('status')).toHaveTextContent('Model process crashed')
    await userEvent.click(screen.getByRole('button', { name: 'Restart' }))
    expect(fake.api.model.restart).toHaveBeenCalledOnce()
  })

  it('does not offer Restart while the model is ready', () => {
    installFakeApi({ state: 'ready', modelPath: 'm.gguf' })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Restart' })).not.toBeInTheDocument()
  })
})

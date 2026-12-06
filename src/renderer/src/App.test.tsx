import { render, screen } from '@testing-library/react'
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
    expect(screen.getByText(/LLM_ENGINE=fake/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })
})

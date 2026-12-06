import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DesktopApi } from '../../shared/api'
import { App } from './App'

const api: DesktopApi = { versions: { electron: '45.6.1', chrome: '140.0', node: '24.0.0' } }

describe('App', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'api', { value: api, configurable: true })
  })

  it('renders the app title and runtime versions from the preload API', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Local AI Desktop' })).toBeInTheDocument()
    expect(screen.getByText(/Electron 45\.6\.1/)).toBeInTheDocument()
  })
})

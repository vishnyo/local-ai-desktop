import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { CATALOG } from '../../../shared/models'
import { ROOMY } from '../test-api'
import { renderApp } from '../test-render'

const recommended = CATALOG.find((m) => m.recommended)
if (!recommended) throw new Error('no recommended model')

/** The list item of a catalog model, found by its name. */
async function card(name: string): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: new RegExp(name) })
  const item = heading.closest('li')
  if (!item) throw new Error(`no card for ${name}`)
  return item
}

describe('model setup', () => {
  it('shows the model list and what works without a model, and downloads nothing by itself', async () => {
    const fake = renderApp({ state: 'none' })
    expect(await screen.findByRole('heading', { name: 'Choose a model' })).toBeInTheDocument()
    expect(screen.getByText(/runs on this computer/)).toBeInTheDocument()
    expect(screen.getByText(/Chat is unavailable until a model is loaded/)).toBeInTheDocument()
    for (const m of CATALOG) await card(m.name)

    const best = await card(recommended.name)
    expect(within(best).getByText('Recommended')).toBeInTheDocument()
    expect(within(best).getByText(/1\.1 GB download/)).toBeInTheDocument()
    expect(within(best).getByText(/4 GB RAM/)).toBeInTheDocument()
    expect(within(best).getByText(recommended.note)).toBeInTheDocument()
    expect(fake.api.model.download).not.toHaveBeenCalled()
  })

  it('downloads after a click, shows progress, and Cancel brings the list back with the reason', async () => {
    const fake = renderApp({ state: 'none' })
    const user = userEvent.setup()
    await user.click(within(await card(recommended.name)).getByRole('button', { name: 'Download' }))
    expect(fake.api.model.download).toHaveBeenCalledWith(recommended.id)

    act(() => fake.emitProgress({ id: recommended.id, done: 250e6, total: 1000e6 }))
    const progress = screen.getByRole('progressbar', { name: `Downloading ${recommended.name}` })
    expect(progress).toHaveAttribute('value', '250000000')
    expect(screen.getByText('25% · 250 MB of 1.0 GB')).toBeInTheDocument()
    // One download at a time.
    for (const button of screen.getAllByRole('button', { name: 'Download' }))
      expect(button).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Cancel download' }))
    expect(fake.api.model.cancelDownload).toHaveBeenCalledOnce()
    await act(async () =>
      fake.endDownload({ ok: false, reason: 'cancelled', message: 'Download cancelled' })
    )
    expect(screen.getByText('Download cancelled')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('shows why a download failed', async () => {
    const fake = renderApp({ state: 'none' })
    await userEvent.click(
      within(await card(recommended.name)).getByRole('button', { name: 'Download' })
    )
    await act(async () =>
      fake.endDownload({ ok: false, reason: 'failed', message: 'connection reset' })
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Download failed: connection reset')
  })

  it('closes when the chosen model starts loading', async () => {
    const fake = renderApp({ state: 'none' })
    await userEvent.click(
      within(await card(recommended.name)).getByRole('button', { name: 'Download' })
    )
    await act(async () => {
      fake.endDownload({ ok: true })
      fake.setStatus({ state: 'loading', modelPath: '/m/qwen.gguf' })
    })
    expect(screen.queryByRole('heading', { name: 'Choose a model' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading model')
  })

  it('warns about low RAM and blocks a model that does not fit on the disk', async () => {
    renderApp({ state: 'none' }, [], {
      ...ROOMY,
      system: { totalRamBytes: 6 * 1024 ** 3, freeDiskBytes: 2 * 1024 ** 3 }
    })
    const big = CATALOG.find((m) => m.minRamGb === 8)
    if (!big) throw new Error('no 8 GB model')
    const bigCard = await card(big.name)
    expect(within(bigCard).getByText(/needs 8 GB RAM, this computer has 6 GB/)).toBeInTheDocument()
    expect(within(bigCard).getByText(/Not enough free disk space/)).toBeInTheDocument()
    expect(within(bigCard).getByRole('button', { name: 'Download' })).toBeDisabled()

    const small = await card(recommended.name)
    expect(within(small).getByText(/Little disk space would be left/)).toBeInTheDocument()
    expect(within(small).getByRole('button', { name: 'Download' })).toBeEnabled()
  })

  it('offers "Use" for a model that is already downloaded', async () => {
    const fake = renderApp({ state: 'none' }, [], { ...ROOMY, downloadedIds: [recommended.id] })
    await userEvent.click(within(await card(recommended.name)).getByRole('button', { name: 'Use' }))
    expect(fake.api.model.download).toHaveBeenCalledWith(recommended.id)
  })

  it('lets the user pick their own .gguf file', async () => {
    const fake = renderApp({ state: 'none' })
    await userEvent.click(await screen.findByRole('button', { name: 'Use my own .gguf file…' }))
    expect(fake.api.model.pickFile).toHaveBeenCalledOnce()
  })

  it('shows why the last model failed to load', async () => {
    renderApp({ state: 'error', modelPath: '/m/x.gguf', message: 'not a GGUF file' })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The model x.gguf failed to load: not a GGUF file'
    )
  })

  it('opens from the status bar while a model is ready, and goes back to the chats', async () => {
    renderApp({ state: 'ready', modelPath: 'fake' })
    const user = userEvent.setup()
    expect(screen.queryByRole('heading', { name: 'Choose a model' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Change model' }))
    expect(await screen.findByRole('heading', { name: 'Choose a model' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to chats' }))
    expect(screen.queryByRole('heading', { name: 'Choose a model' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument()
  })
})

describe('changing the model', () => {
  it('is not possible while a model loads or an answer streams', async () => {
    const fake = renderApp({ state: 'loading', modelPath: '/m/a.gguf' })
    const change = () => screen.getByRole('button', { name: 'Change model' })
    expect(change()).toBeDisabled()

    act(() => fake.setStatus({ state: 'ready', modelPath: '/m/a.gguf' }))
    expect(change()).toBeEnabled()

    await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hi{Enter}')
    expect(change()).toBeDisabled()
    const { request, onEvent } = fake.last()
    act(() =>
      onEvent({
        type: 'done',
        id: request.id,
        reason: 'finished',
        text: 'Hello',
        stats: { tokens: 1, ms: 1 }
      })
    )
    expect(change()).toBeEnabled()
  })
})

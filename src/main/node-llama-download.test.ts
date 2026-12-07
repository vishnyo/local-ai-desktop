import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A stand-in for node-llama-cpp's ModelDownloader: download() resolves once cancel() has been called. */
const fake = vi.hoisted(() => {
  const state = {
    finishCancel: () => {},
    cancelDone: false,
    endDownload: (() => {}) as (path: string) => void
  }
  const downloader = {
    download: vi.fn(
      () =>
        new Promise<string>((resolve) => {
          state.endDownload = resolve
        })
    ),
    cancel: vi.fn(() => {
      state.endDownload('/partial/file.gguf')
      return new Promise<void>((resolve) => {
        state.finishCancel = () => {
          state.cancelDone = true
          resolve()
        }
      })
    })
  }
  return { state, downloader }
})

vi.mock('node-llama-cpp', () => ({
  createModelDownloader: vi.fn(async () => fake.downloader)
}))

const { downloadWithNodeLlama } = await import('./node-llama-download')

describe('downloadWithNodeLlama', () => {
  beforeEach(() => {
    fake.state.cancelDone = false
    fake.downloader.download.mockClear()
    fake.downloader.cancel.mockClear()
  })

  it('returns the file path when the download finishes', async () => {
    const result = downloadWithNodeLlama({
      uri: 'hf:u/r/m.gguf',
      dir: '/d',
      fileName: 'm.gguf',
      onProgress: () => {},
      signal: new AbortController().signal
    })
    await vi.waitFor(() => expect(fake.downloader.download).toHaveBeenCalled())
    fake.state.endDownload('/d/m.gguf')
    expect(await result).toBe('/d/m.gguf')
  })

  it('on abort, waits until node-llama-cpp has finished cancelling, then rejects', async () => {
    const controller = new AbortController()
    let settled = false
    const result = downloadWithNodeLlama({
      uri: 'hf:u/r/m.gguf',
      dir: '/d',
      fileName: 'm.gguf',
      onProgress: () => {},
      signal: controller.signal
    }).finally(() => {
      settled = true
    })
    await vi.waitFor(() => expect(fake.downloader.download).toHaveBeenCalledOnce())
    controller.abort()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fake.downloader.cancel).toHaveBeenCalledOnce()
    expect(settled).toBe(false)

    fake.state.finishCancel()
    await expect(result).rejects.toThrow()
    expect(fake.state.cancelDone).toBe(true)
  })
})

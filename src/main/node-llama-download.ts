import type { DownloadFn } from './model-files'

/** The real `DownloadFn`: node-llama-cpp's downloader (parallel connections, resumable Hugging Face URIs). */
export const downloadWithNodeLlama: DownloadFn = async ({
  uri,
  dir,
  fileName,
  onProgress,
  signal
}) => {
  // Loaded on first use, so starting the app does not pay for node-llama-cpp in the main process.
  const { createModelDownloader } = await import('node-llama-cpp')
  const downloader = await createModelDownloader({
    modelUri: uri,
    dirPath: dir,
    fileName,
    skipExisting: false,
    onProgress: ({ downloadedSize, totalSize }) => onProgress(downloadedSize, totalSize)
  })

  // Not passing `signal` on: node-llama-cpp would then start cancelling without waiting for it, and the
  // caller could delete the folder while the downloader still holds its file open (EBUSY on Windows).
  let cancelling: Promise<void> | null = null
  const onAbort = (): void => {
    cancelling = downloader.cancel()
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const path = await downloader.download()
    signal.throwIfAborted()
    return path
  } catch (error) {
    signal.throwIfAborted()
    throw error
  } finally {
    signal.removeEventListener('abort', onAbort)
    await (cancelling as Promise<void> | null)?.catch(() => {})
  }
}

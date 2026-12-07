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
  return downloader.download({ signal })
}

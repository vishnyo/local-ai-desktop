import { vi } from 'vitest'
import type { DesktopApi } from '../../shared/api'
import type { Chat } from '../../shared/chat'
import { CATALOG } from '../../shared/models'
import type {
  CatalogInfo,
  DownloadProgress,
  DownloadResult,
  GenerateRequest,
  LlmEvent,
  ModelStatus
} from '../../shared/protocol'

const GB = 1e9
/** A roomy computer with nothing downloaded yet. */
export const ROOMY: CatalogInfo = {
  models: [...CATALOG],
  system: { totalRamBytes: 16 * GB, freeDiskBytes: 100 * GB },
  downloadedIds: []
}

/** A `window.api` for component tests: records calls and lets the test play the LLM process. */
export function installFakeApi(
  status: ModelStatus = { state: 'ready', modelPath: 'fake' },
  savedChats: Chat[] = [],
  catalog: CatalogInfo = ROOMY
) {
  const requests: { request: Omit<GenerateRequest, 'type'>; onEvent: (e: LlmEvent) => void }[] = []
  const statusListeners = new Set<(s: ModelStatus) => void>()
  let currentStatus = status
  const disk = new Map(savedChats.map((c) => [c.id, c]))
  const progressListeners = new Set<(p: DownloadProgress) => void>()
  let finishDownload: (result: DownloadResult) => void = () => {}
  const api = {
    versions: { electron: '45.6.1', chrome: '140.0', node: '24.0.0' },
    llm: {
      generate: vi.fn((request: Omit<GenerateRequest, 'type'>, onEvent: (e: LlmEvent) => void) => {
        requests.push({ request, onEvent })
      }),
      abort: vi.fn()
    },
    model: {
      onStatus: (listener: (s: ModelStatus) => void) => {
        statusListeners.add(listener)
        listener(currentStatus)
        return () => statusListeners.delete(listener)
      },
      restart: vi.fn(),
      catalog: vi.fn(async () => catalog),
      download: vi.fn(
        () =>
          new Promise<DownloadResult>((resolve) => {
            finishDownload = resolve
          })
      ),
      cancelDownload: vi.fn(),
      pickFile: vi.fn(async (): Promise<string | null> => null),
      onDownloadProgress: (listener: (p: DownloadProgress) => void) => {
        progressListeners.add(listener)
        return () => progressListeners.delete(listener)
      }
    },
    chats: {
      list: vi.fn(async () => [...disk.values()].sort((a, b) => b.updatedAt - a.updatedAt)),
      save: vi.fn(async (chat: Chat) => {
        disk.set(chat.id, chat)
      }),
      remove: vi.fn(async (id: string) => {
        disk.delete(id)
      })
    }
  } satisfies DesktopApi
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  const last = () => {
    const r = requests.at(-1)
    if (!r) throw new Error('generate was not called')
    return r
  }
  /** Plays main sending a new model status (e.g. a crash). */
  const setStatus = (next: ModelStatus) => {
    currentStatus = next
    for (const listener of statusListeners) listener(next)
  }
  /** Plays main reporting download progress. */
  const emitProgress = (progress: DownloadProgress) => {
    for (const listener of progressListeners) listener(progress)
  }
  /** Plays main ending the running download. */
  const endDownload = (result: DownloadResult) => finishDownload(result)
  return { api, requests, last, setStatus, disk, emitProgress, endDownload }
}

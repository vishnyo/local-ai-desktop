import type { Chat } from './chat'
import type {
  CatalogInfo,
  DownloadProgress,
  DownloadResult,
  GenerateRequest,
  LlmEvent,
  ModelStatus
} from './protocol'

/**
 * The only surface the renderer gets from the preload script (`window.api`).
 * Keep it narrow: named, typed operations — never a generic `invoke(channel)` or raw `ipcRenderer`.
 */
export interface DesktopApi {
  readonly versions: Readonly<{ electron: string; chrome: string; node: string }>
  readonly llm: {
    /** Starts an answer. Every event for `request.id` goes to `onEvent`, ending with `done` or `error`. */
    generate(request: Omit<GenerateRequest, 'type'>, onEvent: (event: LlmEvent) => void): void
    abort(id: string): void
  }
  readonly model: {
    /** Calls `listener` with the current status, then on every change. Returns an unsubscribe function. */
    onStatus(listener: (status: ModelStatus) => void): () => void
    /** Starts a fresh model process and loads the last model again (after a crash). */
    restart(): void
    /** The built-in model list, this computer's RAM and free disk, and which models are downloaded. */
    catalog(): Promise<CatalogInfo>
    /**
     * Downloads a catalog model (or uses the file if it is already there), then main loads it and
     * remembers it for the next start. Resolves when the download ends, however it ends.
     */
    download(id: string): Promise<DownloadResult>
    cancelDownload(): void
    /** Opens a file dialog for the user's own .gguf; main loads and remembers it. Null if cancelled. */
    pickFile(): Promise<string | null>
    /** Calls `listener` while a download runs. Returns an unsubscribe function. */
    onDownloadProgress(listener: (progress: DownloadProgress) => void): () => void
  }
  /** Saved chats, one file per chat in the app's data folder. */
  readonly chats: {
    /** Every chat that could be read, newest first. */
    list(): Promise<Chat[]>
    save(chat: Chat): Promise<void>
    remove(id: string): Promise<void>
  }
}

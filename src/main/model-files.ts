import { access, mkdir, rename, rm, statfs } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { CATALOG, findCatalogModel, type SystemInfo } from '../shared/models'
import type { CatalogInfo, DownloadProgress, DownloadResult } from '../shared/protocol'
import type { SettingsStore } from './settings'

/** Downloads one model file into `dir` as `fileName` and resolves with its path. Rejects on abort. */
export type DownloadFn = (options: {
  uri: string
  dir: string
  fileName: string
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
}) => Promise<string>

export interface ModelFilesDeps {
  modelsDir: string
  download: DownloadFn
  systemInfo: () => Promise<SystemInfo>
  settings: SettingsStore
  /** Loads a model in the LLM process (the supervisor's `load`). */
  load: (modelPath: string) => void
  onProgress: (progress: DownloadProgress) => void
  /** Shows the open-file dialog; null when the user cancels it. */
  pickFile: () => Promise<string | null>
  now?: () => number
  /** Deletes a folder; defaults to `rm` with retries. */
  removeDir?: (path: string) => Promise<void>
}

export interface ModelFiles {
  catalog(): Promise<CatalogInfo>
  /** Downloads a catalog model (unless it is already on disk), then loads and remembers it. */
  download(id: string): Promise<DownloadResult>
  cancelDownload(): void
  /** Lets the user pick their own `.gguf`, then loads and remembers it. Null if they cancel. */
  pickFile(): Promise<string | null>
  /** The model chosen last time, if its file still exists. */
  rememberedModel(): Promise<string | undefined>
}

/** Progress goes over IPC to the window; more often than this is wasted work. */
const PROGRESS_INTERVAL_MS = 100

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/** Total RAM, and the free space on the disk that holds `dir` (created if missing). */
export async function readSystemInfo(dir: string): Promise<SystemInfo> {
  await mkdir(dir, { recursive: true })
  const disk = await statfs(dir)
  return { totalRamBytes: totalmem(), freeDiskBytes: disk.bavail * disk.bsize }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Model files in `userData/models`. A download goes to a temp folder first and is moved next to the
 * other models only when complete, so a cancelled or failed download leaves nothing half-written behind.
 */
export function createModelFiles(deps: ModelFilesDeps): ModelFiles {
  const now = deps.now ?? Date.now
  // Retries: on Windows a file can stay locked for a moment after its handle is closed.
  const removeDir =
    deps.removeDir ??
    ((path: string) => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  let active: AbortController | null = null

  const fileOf = (id: string): string => join(deps.modelsDir, `${id}.gguf`)

  async function use(modelPath: string): Promise<void> {
    await deps.settings.save({ modelPath })
    deps.load(modelPath)
  }

  return {
    async catalog() {
      const onDisk = await Promise.all(CATALOG.map((m) => exists(fileOf(m.id))))
      return {
        models: [...CATALOG],
        system: await deps.systemInfo(),
        downloadedIds: CATALOG.filter((_, i) => onDisk[i]).map((m) => m.id)
      }
    },

    async download(id) {
      const model = findCatalogModel(id)
      if (!model) return { ok: false, reason: 'failed', message: 'Unknown model' }
      if (active) return { ok: false, reason: 'failed', message: 'Another download is in progress' }

      const target = fileOf(model.id)
      if (await exists(target)) {
        await use(target)
        return { ok: true }
      }

      const controller = new AbortController()
      active = controller
      const partialDir = join(deps.modelsDir, `.partial-${model.id}`)
      let lastSent = -Infinity
      const report = (done: number, total: number, force = false): void => {
        const time = now()
        if (!force && done !== total && time - lastSent < PROGRESS_INTERVAL_MS) return
        lastSent = time
        deps.onProgress({ id: model.id, done, total })
      }

      try {
        await removeDir(partialDir)
        await mkdir(partialDir, { recursive: true })
        report(0, model.sizeBytes, true)
        const file = await deps.download({
          uri: model.uri,
          dir: partialDir,
          fileName: `${model.id}.gguf`,
          onProgress: report,
          signal: controller.signal
        })
        // A downloader may return instead of throwing when stopped; its file is then incomplete.
        controller.signal.throwIfAborted()
        await rename(file, target)
        await use(target)
        return { ok: true }
      } catch (error) {
        if (controller.signal.aborted)
          return { ok: false, reason: 'cancelled', message: 'Download cancelled' }
        return { ok: false, reason: 'failed', message: messageOf(error) }
      } finally {
        active = null
        // A leftover folder is only wasted space; it is removed again before the next download.
        await removeDir(partialDir).catch((error: unknown) =>
          console.error(`Could not remove ${partialDir}: ${messageOf(error)}`)
        )
      }
    },

    cancelDownload() {
      active?.abort()
    },

    async pickFile() {
      const path = await deps.pickFile()
      if (path !== null) await use(path)
      return path
    },

    async rememberedModel() {
      const { modelPath } = await deps.settings.load()
      return modelPath !== undefined && (await exists(modelPath)) ? modelPath : undefined
    }
  }
}

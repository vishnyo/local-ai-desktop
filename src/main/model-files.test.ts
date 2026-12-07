import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '../shared/models'
import type { DownloadProgress } from '../shared/protocol'
import { createModelFiles, readSystemInfo, type DownloadFn } from './model-files'
import { createSettingsStore } from './settings'

const [model] = CATALOG
if (!model) throw new Error('empty catalog')

/** Writes half the file, reports progress, then waits for `finish` (or the abort signal). */
function controllableDownload() {
  let finish: (outcome: 'ok' | Error) => void = () => {}
  const download = vi.fn<DownloadFn>(async ({ dir, fileName, onProgress, signal }) => {
    const file = join(dir, fileName)
    await writeFile(file, 'half')
    onProgress(5, 10)
    const outcome = await new Promise<'ok' | Error>((resolve) => {
      finish = resolve
      signal.addEventListener('abort', () => resolve(new Error('aborted')))
    })
    if (outcome instanceof Error) throw outcome
    await writeFile(file, 'whole')
    onProgress(10, 10)
    return file
  })
  return { download, finish: (outcome: 'ok' | Error) => finish(outcome) }
}

describe('createModelFiles', () => {
  let root: string
  let modelsDir: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'model-files-'))
    modelsDir = join(root, 'models')
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  function setup(
    download: DownloadFn,
    pickFile = vi.fn(async () => null as string | null),
    removeDir?: (path: string) => Promise<void>
  ) {
    const settings = createSettingsStore(join(root, 'settings.json'))
    const load = vi.fn()
    const progress: DownloadProgress[] = []
    let time = 0
    const files = createModelFiles({
      modelsDir,
      download,
      systemInfo: async () => ({ totalRamBytes: 16e9, freeDiskBytes: 100e9 }),
      settings,
      load,
      onProgress: (p) => progress.push(p),
      pickFile,
      now: () => (time += 50),
      ...(removeDir && { removeDir })
    })
    return { files, settings, load, progress, pickFile }
  }

  /** Lets the fake download reach the point where it waits. */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

  it('downloads into the models folder, then remembers and loads the model', async () => {
    const fake = controllableDownload()
    const { files, settings, load, progress } = setup(fake.download)
    const result = files.download(model.id)
    await tick()
    fake.finish('ok')

    const path = join(modelsDir, `${model.id}.gguf`)
    expect(await result).toEqual({ ok: true })
    expect(await readdir(modelsDir)).toEqual([`${model.id}.gguf`])
    expect(load).toHaveBeenCalledWith(path)
    expect(await settings.load()).toEqual({ modelPath: path })
    expect(fake.download).toHaveBeenCalledWith(expect.objectContaining({ uri: model.uri }))
    expect(progress.at(0)).toEqual({ id: model.id, done: 0, total: model.sizeBytes })
    expect(progress.at(-1)).toEqual({ id: model.id, done: 10, total: 10 })
  })

  it('cancel removes the partial file and loads nothing', async () => {
    const fake = controllableDownload()
    const { files, settings, load } = setup(fake.download)
    const result = files.download(model.id)
    await tick()
    expect(await readdir(modelsDir)).toEqual([`.partial-${model.id}`])

    files.cancelDownload()
    expect(await result).toEqual({ ok: false, reason: 'cancelled', message: 'Download cancelled' })
    expect(await readdir(modelsDir)).toEqual([])
    expect(load).not.toHaveBeenCalled()
    expect(await settings.load()).toEqual({})
  })

  it('treats a download that returns after cancel as cancelled, not as a finished file', async () => {
    const holder: { files?: ReturnType<typeof setup>['files'] } = {}
    const download: DownloadFn = async ({ dir, fileName }) => {
      const file = join(dir, fileName)
      await writeFile(file, 'half')
      holder.files?.cancelDownload()
      return file
    }
    const ctx = setup(download)
    holder.files = ctx.files
    expect(await ctx.files.download(model.id)).toEqual({
      ok: false,
      reason: 'cancelled',
      message: 'Download cancelled'
    })
    expect(await readdir(modelsDir)).toEqual([])
    expect(ctx.load).not.toHaveBeenCalled()
  })

  it('a cleanup that fails (a file still locked on Windows) does not block the next download', async () => {
    const fake = controllableDownload()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let calls = 0
    // The first removal (before the download) works; the cleanup after Cancel fails.
    const removeDir = async (path: string) => {
      if (++calls === 2) throw new Error('EBUSY: resource busy or locked')
      await rm(path, { recursive: true, force: true })
    }
    const { files } = setup(fake.download, undefined, removeDir)
    const first = files.download(model.id)
    await tick()
    files.cancelDownload()
    expect(await first).toEqual({ ok: false, reason: 'cancelled', message: 'Download cancelled' })
    expect(error).toHaveBeenCalledOnce()

    const second = files.download(model.id)
    await tick()
    fake.finish('ok')
    expect(await second).toEqual({ ok: true })
    error.mockRestore()
  })

  it('a failed download reports why and removes the partial file', async () => {
    const fake = controllableDownload()
    const { files, load } = setup(fake.download)
    const result = files.download(model.id)
    await tick()
    fake.finish(new Error('connection reset'))

    expect(await result).toEqual({ ok: false, reason: 'failed', message: 'connection reset' })
    expect(await readdir(modelsDir)).toEqual([])
    expect(load).not.toHaveBeenCalled()
  })

  it('refuses a second download while one is running', async () => {
    const fake = controllableDownload()
    const { files } = setup(fake.download)
    const first = files.download(model.id)
    await tick()
    expect(await files.download(model.id)).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Another download is in progress'
    })
    fake.finish('ok')
    expect(await first).toEqual({ ok: true })
  })

  it('refuses an id that is not in the catalog', async () => {
    const fake = controllableDownload()
    const { files } = setup(fake.download)
    expect(await files.download('../evil')).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Unknown model'
    })
    expect(fake.download).not.toHaveBeenCalled()
  })

  it('loads an already downloaded model without downloading it again', async () => {
    const fake = controllableDownload()
    const { files, load } = setup(fake.download)
    await mkdir(modelsDir, { recursive: true })
    await writeFile(join(modelsDir, `${model.id}.gguf`), 'whole')

    expect(await files.download(model.id)).toEqual({ ok: true })
    expect(fake.download).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledWith(join(modelsDir, `${model.id}.gguf`))
  })

  it('sends progress at most every 100 ms, plus the last one', async () => {
    const download: DownloadFn = async ({ dir, fileName, onProgress }) => {
      // The fake clock moves 50 ms per reading, so every second report is due.
      for (let done = 1; done <= 10; done++) onProgress(done, 10)
      const file = join(dir, fileName)
      await writeFile(file, 'whole')
      return file
    }
    const { files, progress } = setup(download)
    await files.download(model.id)
    expect(progress.map((p) => p.done)).toEqual([0, 2, 4, 6, 8, 10])
  })

  it('lists the catalog with the system info and which models are on disk', async () => {
    const { files } = setup(controllableDownload().download)
    await mkdir(modelsDir, { recursive: true })
    await writeFile(join(modelsDir, `${model.id}.gguf`), 'whole')
    expect(await files.catalog()).toEqual({
      models: CATALOG,
      system: { totalRamBytes: 16e9, freeDiskBytes: 100e9 },
      downloadedIds: [model.id]
    })
  })

  it('loads and remembers a .gguf the user picked; nothing when the dialog is cancelled', async () => {
    const pickFile = vi.fn<() => Promise<string | null>>()
    const { files, load, settings } = setup(controllableDownload().download, pickFile)

    pickFile.mockResolvedValueOnce(null)
    expect(await files.pickFile()).toBeNull()
    expect(load).not.toHaveBeenCalled()

    pickFile.mockResolvedValueOnce('/my/own.gguf')
    expect(await files.pickFile()).toBe('/my/own.gguf')
    expect(load).toHaveBeenCalledWith('/my/own.gguf')
    expect(await settings.load()).toEqual({ modelPath: '/my/own.gguf' })
  })

  it('offers the remembered model on start only while its file still exists', async () => {
    const { files, settings } = setup(controllableDownload().download)
    const path = join(root, 'kept.gguf')
    await settings.save({ modelPath: path })
    expect(await files.rememberedModel()).toBeUndefined()
    await writeFile(path, 'whole')
    expect(await files.rememberedModel()).toBe(path)
  })
})

describe('readSystemInfo', () => {
  it('reads total RAM and the free space of the folder, creating it if needed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'system-info-'))
    try {
      const info = await readSystemInfo(join(root, 'models'))
      expect(info.totalRamBytes).toBeGreaterThan(0)
      expect(info.freeDiskBytes).toBeGreaterThan(0)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

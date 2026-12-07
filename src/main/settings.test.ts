import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSettingsStore } from './settings'

describe('createSettingsStore', () => {
  let dir: string
  let file: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'settings-'))
    file = join(dir, 'nested', 'settings.json')
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('starts empty when there is no file yet', async () => {
    expect(await createSettingsStore(file).load()).toEqual({})
  })

  it('remembers the chosen model path, written atomically', async () => {
    const store = createSettingsStore(file)
    await store.save({ modelPath: '/models/a.gguf' })
    expect(await createSettingsStore(file).load()).toEqual({ modelPath: '/models/a.gguf' })
    expect(await readdir(join(dir, 'nested'))).toEqual(['settings.json'])
  })

  it('starts empty, with a logged reason, when the file is damaged', async () => {
    await createSettingsStore(file).save({})
    await writeFile(file, '{not json', 'utf8')
    const onError = vi.fn()
    expect(await createSettingsStore(file, onError).load()).toEqual({})
    expect(onError).toHaveBeenCalledOnce()
  })

  it('ignores a file from another schema version', async () => {
    await createSettingsStore(file).save({})
    await writeFile(file, JSON.stringify({ schemaVersion: 2, modelPath: 'x' }), 'utf8')
    expect(await createSettingsStore(file, () => {}).load()).toEqual({})
  })
})

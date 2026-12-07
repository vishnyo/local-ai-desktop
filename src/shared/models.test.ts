import { describe, expect, it } from 'vitest'
import { CATALOG, checkFit, findCatalogModel, type CatalogModel } from './models'

const GIB = 1024 ** 3

const model: CatalogModel = {
  id: 'm',
  name: 'Model',
  uri: 'hf:user/repo/model.gguf',
  sizeBytes: 2 * GIB,
  minRamGb: 8,
  note: ''
}

describe('checkFit', () => {
  it('fits with enough RAM and disk', () => {
    expect(checkFit(model, { totalRamBytes: 8 * GIB, freeDiskBytes: 3 * GIB })).toEqual({
      ok: true,
      warnings: []
    })
  })

  it('warns about low RAM but still allows the download', () => {
    expect(checkFit(model, { totalRamBytes: 8 * GIB - 1, freeDiskBytes: 10 * GIB })).toEqual({
      ok: true,
      warnings: ['low-ram']
    })
  })

  it('warns about low disk when less than 1 GiB would be left after the download', () => {
    expect(checkFit(model, { totalRamBytes: 16 * GIB, freeDiskBytes: 3 * GIB - 1 })).toEqual({
      ok: true,
      warnings: ['low-disk']
    })
  })

  it('refuses when the file does not fit on the disk at all', () => {
    expect(checkFit(model, { totalRamBytes: 4 * GIB, freeDiskBytes: 2 * GIB - 1 })).toEqual({
      ok: false,
      warnings: ['low-ram', 'low-disk']
    })
  })
})

describe('CATALOG', () => {
  it('has 2–3 models, unique ids, exactly one recommended', () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(2)
    expect(CATALOG.length).toBeLessThanOrEqual(3)
    expect(new Set(CATALOG.map((m) => m.id)).size).toBe(CATALOG.length)
    expect(CATALOG.filter((m) => m.recommended)).toHaveLength(1)
  })

  it('uses ids that are safe as file names and single-file Hugging Face URIs', () => {
    for (const m of CATALOG) {
      expect(m.id).toMatch(/^[a-z0-9][a-z0-9.-]*$/)
      expect(m.uri).toMatch(/^hf:[^/]+\/[^/]+\/[^/]+\.gguf$/)
    }
  })

  it('finds a model by id and nothing for an unknown id', () => {
    const [first] = CATALOG
    expect(findCatalogModel(first?.id)).toBe(first)
    expect(findCatalogModel('nope')).toBeUndefined()
    expect(findCatalogModel(42)).toBeUndefined()
  })
})

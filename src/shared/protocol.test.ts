import { describe, expect, it } from 'vitest'
import {
  parseCatalogInfo,
  parseControlEvent,
  parseControlRequest,
  parseDownloadProgress,
  parseDownloadResult,
  parseLlmEvent,
  parseLlmRequest,
  parseModelStatus,
  type LlmEvent,
  type LlmRequest
} from './protocol'

const generate: LlmRequest = {
  type: 'generate',
  id: 'r1',
  chatId: 'c1',
  turns: [
    { role: 'user', text: 'Hi' },
    { role: 'assistant', text: 'Hello!' },
    { role: 'user', text: 'How are you?' }
  ],
  params: { temperature: 0.7, maxTokens: 1024 }
}

describe('parseLlmRequest', () => {
  it('accepts valid generate and abort requests unchanged', () => {
    expect(parseLlmRequest(generate)).toEqual(generate)
    expect(parseLlmRequest({ type: 'abort', id: 'r1' })).toEqual({ type: 'abort', id: 'r1' })
  })

  it.each([
    ['unknown type', { type: 'explode', id: 'r1' }],
    ['missing id', { ...generate, id: undefined }],
    ['empty id', { type: 'abort', id: '' }],
    ['no turns', { ...generate, turns: [] }],
    ['turns ending with assistant', { ...generate, turns: [{ role: 'assistant', text: 'x' }] }],
    ['unknown role', { ...generate, turns: [{ role: 'system', text: 'x' }] }],
    ['temperature below 0', { ...generate, params: { temperature: -0.1, maxTokens: 10 } }],
    ['temperature above 2', { ...generate, params: { temperature: 2.1, maxTokens: 10 } }],
    ['maxTokens of 0', { ...generate, params: { temperature: 1, maxTokens: 0 } }],
    ['fractional maxTokens', { ...generate, params: { temperature: 1, maxTokens: 1.5 } }],
    ['not an object', 'generate'],
    ['null', null]
  ])('rejects %s', (_name, raw) => {
    expect(parseLlmRequest(raw)).toBeNull()
  })
})

describe('parseLlmEvent', () => {
  it('accepts chunk, done and error events', () => {
    const events: LlmEvent[] = [
      { type: 'chunk', id: 'r1', text: 'Hel' },
      {
        type: 'done',
        id: 'r1',
        reason: 'stopped',
        text: '',
        stats: { tokens: 0, ms: 3.5 }
      },
      { type: 'error', id: 'unknown', code: 'invalid-request', message: 'bad' }
    ]
    for (const event of events) expect(parseLlmEvent(event)).toEqual(event)
  })

  it('rejects an unknown done reason and an unknown error code', () => {
    expect(
      parseLlmEvent({
        type: 'done',
        id: 'r1',
        reason: 'bored',
        text: '',
        stats: { tokens: 0, ms: 0 }
      })
    ).toBeNull()
    expect(parseLlmEvent({ type: 'error', id: 'r1', code: 'oops', message: '' })).toBeNull()
  })
})

describe('control messages', () => {
  it('accepts load and connect requests', () => {
    expect(parseControlRequest({ type: 'load', modelPath: '/m.gguf' })).toEqual({
      type: 'load',
      modelPath: '/m.gguf'
    })
    expect(parseControlRequest({ type: 'connect' })).toEqual({ type: 'connect' })
    expect(parseControlRequest({ type: 'load', modelPath: '' })).toBeNull()
  })

  it('accepts loaded and load-failed events', () => {
    expect(parseControlEvent({ type: 'loaded', modelPath: '/m.gguf' })).toEqual({
      type: 'loaded',
      modelPath: '/m.gguf'
    })
    expect(parseControlEvent({ type: 'load-failed', message: 'no file' })).toEqual({
      type: 'load-failed',
      message: 'no file'
    })
    expect(parseControlEvent({ type: 'ready' })).toBeNull()
  })
})

describe('parseModelStatus', () => {
  it('accepts known states and rejects unknown ones', () => {
    expect(parseModelStatus({ state: 'ready', modelPath: 'fake' })).toEqual({
      state: 'ready',
      modelPath: 'fake'
    })
    expect(parseModelStatus({ state: 'sleeping' })).toBeNull()
  })
})

describe('model choice messages', () => {
  const info = {
    models: [
      {
        id: 'a',
        name: 'A',
        uri: 'hf:u/r/a.gguf',
        sizeBytes: 10,
        minRamGb: 4,
        note: '',
        recommended: true
      }
    ],
    system: { totalRamBytes: 1, freeDiskBytes: 2 },
    downloadedIds: ['a']
  }

  it('accepts a catalog, progress and both kinds of download result', () => {
    expect(parseCatalogInfo(info)).toEqual(info)
    expect(parseDownloadProgress({ id: 'a', done: 1, total: 2 })).toEqual({
      id: 'a',
      done: 1,
      total: 2
    })
    expect(parseDownloadResult({ ok: true })).toEqual({ ok: true })
    const cancelled = { ok: false, reason: 'cancelled', message: 'Download cancelled' }
    expect(parseDownloadResult(cancelled)).toEqual(cancelled)
  })

  it('rejects malformed ones', () => {
    expect(
      parseCatalogInfo({ ...info, system: { totalRamBytes: -1, freeDiskBytes: 2 } })
    ).toBeNull()
    expect(parseCatalogInfo({ ...info, downloadedIds: [''] })).toBeNull()
    expect(parseDownloadProgress({ id: 'a', done: -1, total: 2 })).toBeNull()
    expect(parseDownloadResult({ ok: false, reason: 'gone', message: '' })).toBeNull()
    expect(parseDownloadResult({ ok: false })).toBeNull()
  })
})

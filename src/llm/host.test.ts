import { describe, expect, it, vi } from 'vitest'
import type { GenerateRequest, LlmEvent } from '../shared/protocol'
import type { LlmEngine } from './engine'
import { FakeEngine } from './fake-engine'
import { createLlmHost } from './host'

const request = (id: string): GenerateRequest => ({
  type: 'generate',
  id,
  chatId: 'c1',
  turns: [{ role: 'user', text: 'Hi' }],
  params: { temperature: 0.7, maxTokens: 100 }
})

/** Resolves once `send` has been called with a `done` or `error` event for `id`. */
function finished(events: LlmEvent[], id: string): Promise<void> {
  return vi.waitFor(() => {
    if (!events.some((e) => e.id === id && (e.type === 'done' || e.type === 'error')))
      throw new Error('not finished')
  })
}

async function setup(engine: LlmEngine = new FakeEngine({ tokens: ['a', 'b', 'c'], delayMs: 1 })) {
  const events: LlmEvent[] = []
  const host = createLlmHost(engine, (e) => events.push(e))
  await host.load('fake')
  return { host, events }
}

describe('createLlmHost', () => {
  it('streams chunks and then done{finished} with stats', async () => {
    const { host, events } = await setup()
    host.handle(request('r1'))
    await finished(events, 'r1')
    expect(events.slice(0, 3)).toEqual([
      { type: 'chunk', id: 'r1', text: 'a' },
      { type: 'chunk', id: 'r1', text: 'b' },
      { type: 'chunk', id: 'r1', text: 'c' }
    ])
    expect(events[3]).toMatchObject({ type: 'done', id: 'r1', reason: 'finished', text: 'abc' })
    const done = events[3]
    if (done?.type !== 'done') throw new Error('expected done')
    expect(done.stats.tokens).toBe(3)
    expect(done.stats.ms).toBeGreaterThan(0)
  })

  it('abort mid-stream → done{stopped} with the partial text', async () => {
    const events: LlmEvent[] = []
    const host = createLlmHost(
      new FakeEngine({ tokens: ['a', 'b', 'c', 'd'], delayMs: 1 }),
      (e) => {
        events.push(e)
        if (e.type === 'chunk' && e.text === 'b') host.handle({ type: 'abort', id: 'r1' })
      }
    )
    await host.load('fake')
    host.handle(request('r1'))
    await finished(events, 'r1')
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'stopped', text: 'ab' })
  })

  it('abort before the first chunk → done{stopped} with empty text', async () => {
    const { host, events } = await setup(new FakeEngine({ tokens: ['a'], delayMs: 50 }))
    host.handle(request('r1'))
    host.handle({ type: 'abort', id: 'r1' })
    await finished(events, 'r1')
    expect(events).toEqual([
      expect.objectContaining({ type: 'done', id: 'r1', reason: 'stopped', text: '' })
    ])
  })

  it('ignores an abort for a request that is not running', async () => {
    const { host, events } = await setup()
    host.handle(request('r1'))
    host.handle({ type: 'abort', id: 'other' })
    await finished(events, 'r1')
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'finished' })
  })

  it('a second generate while busy → error{busy}, and the first one continues', async () => {
    const { host, events } = await setup()
    host.handle(request('r1'))
    host.handle(request('r2'))
    await finished(events, 'r1')
    expect(events.find((e) => e.id === 'r2')).toMatchObject({ type: 'error', code: 'busy' })
    expect(events.at(-1)).toMatchObject({ type: 'done', id: 'r1', reason: 'finished' })
  })

  it('is idle again after a generation, so the next request runs', async () => {
    const { host, events } = await setup()
    host.handle(request('r1'))
    await finished(events, 'r1')
    host.handle(request('r2'))
    await finished(events, 'r2')
    expect(events.at(-1)).toMatchObject({ type: 'done', id: 'r2', reason: 'finished' })
  })

  it('generate before load → error{not-loaded}', () => {
    const events: LlmEvent[] = []
    const host = createLlmHost(new FakeEngine(), (e) => events.push(e))
    host.handle(request('r1'))
    expect(events).toEqual([expect.objectContaining({ id: 'r1', code: 'not-loaded' })])
  })

  it('invalid message → error{invalid-request}, with id "unknown" when there is none', async () => {
    const { host, events } = await setup()
    host.handle({ type: 'generate', id: 'r1' })
    host.handle('garbage')
    expect(events).toEqual([
      expect.objectContaining({ type: 'error', id: 'r1', code: 'invalid-request' }),
      expect.objectContaining({ type: 'error', id: 'unknown', code: 'invalid-request' })
    ])
  })

  it('engine failure → error{generation-failed}, and the host is idle again', async () => {
    const { host, events } = await setup(
      new FakeEngine({ tokens: ['a', 'b'], delayMs: 1, failAt: 1 })
    )
    host.handle(request('r1'))
    await finished(events, 'r1')
    expect(events.at(-1)).toMatchObject({
      type: 'error',
      id: 'r1',
      code: 'generation-failed',
      message: 'Fake engine failure'
    })
    host.handle(request('r2'))
    await finished(events, 'r2')
    expect(events.at(-1)).toMatchObject({ type: 'error', id: 'r2', code: 'generation-failed' })
  })

  it('load failure rejects and leaves the host not loaded', async () => {
    const engine: LlmEngine = {
      load: () => Promise.reject(new Error('bad file')),
      generate: () => Promise.reject(new Error('unreachable'))
    }
    const events: LlmEvent[] = []
    const host = createLlmHost(engine, (e) => events.push(e))
    await expect(host.load('/broken.gguf')).rejects.toThrow('bad file')
    host.handle(request('r1'))
    expect(events).toEqual([expect.objectContaining({ code: 'not-loaded' })])
  })
})

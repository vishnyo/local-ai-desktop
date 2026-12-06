import { describe, expect, it } from 'vitest'
import type { ChatTurn } from '../shared/protocol'
import { FakeEngine } from './fake-engine'

const turns: ChatTurn[] = [{ role: 'user', text: 'Hi' }]
const params = { temperature: 0.7, maxTokens: 100 }

async function loaded(opts?: ConstructorParameters<typeof FakeEngine>[0]): Promise<FakeEngine> {
  const engine = new FakeEngine({ delayMs: 0, ...opts })
  await engine.load('fake')
  return engine
}

describe('FakeEngine', () => {
  it('emits the scripted tokens in order and returns the full text', async () => {
    const engine = await loaded({ tokens: ['a', 'b', 'c'] })
    const chunks: string[] = []
    const result = await engine.generate(
      turns,
      params,
      (t) => chunks.push(t),
      new AbortController().signal
    )
    expect(chunks).toEqual(['a', 'b', 'c'])
    expect(result).toEqual({ text: 'abc', tokens: 3 })
  })

  it('resolves with the partial text when aborted mid-stream', async () => {
    const engine = await loaded({ tokens: ['a', 'b', 'c', 'd'] })
    const controller = new AbortController()
    const result = await engine.generate(
      turns,
      params,
      (t) => {
        if (t === 'b') controller.abort()
      },
      controller.signal
    )
    expect(result).toEqual({ text: 'ab', tokens: 2 })
  })

  it('stops at maxTokens', async () => {
    const engine = await loaded({ tokens: ['a', 'b', 'c'] })
    const result = await engine.generate(
      turns,
      { temperature: 0, maxTokens: 2 },
      () => {},
      new AbortController().signal
    )
    expect(result.text).toBe('ab')
  })

  it('rejects at the failAt token', async () => {
    const engine = await loaded({ tokens: ['a', 'b', 'c'], failAt: 1 })
    const chunks: string[] = []
    await expect(
      engine.generate(turns, params, (t) => chunks.push(t), new AbortController().signal)
    ).rejects.toThrow('Fake engine failure')
    expect(chunks).toEqual(['a'])
  })

  it('rejects generate before load', async () => {
    const engine = new FakeEngine({ delayMs: 0 })
    await expect(
      engine.generate(turns, params, () => {}, new AbortController().signal)
    ).rejects.toThrow('No model loaded')
  })

  it('by default answers with a reply that quotes the last user message', async () => {
    const engine = await loaded()
    const result = await engine.generate(
      [{ role: 'user', text: 'ping' }],
      params,
      () => {},
      new AbortController().signal
    )
    expect(result.text).toContain('"ping"')
    expect(result.tokens).toBeGreaterThan(5)
  })
})

import { describe, expect, it } from 'vitest'
import type { ChatTurn } from '../shared/protocol'
import { NodeLlamaEngine, toChatHistory } from './node-llama-engine'

describe('toChatHistory', () => {
  it('maps user turns to user items and assistant turns to model responses', () => {
    expect(
      toChatHistory([
        { role: 'user', text: 'Hi' },
        { role: 'assistant', text: 'Hello!' }
      ])
    ).toEqual([
      { type: 'user', text: 'Hi' },
      { type: 'model', response: ['Hello!'] }
    ])
  })
})

describe('NodeLlamaEngine without a model', () => {
  it('rejects generate before load', async () => {
    await expect(
      new NodeLlamaEngine().generate(
        [{ role: 'user', text: 'Hi' }],
        { temperature: 0, maxTokens: 8 },
        () => {},
        new AbortController().signal
      )
    ).rejects.toThrow('No model loaded')
  })
})

/**
 * Runs a real model. Set LLM_TEST_MODEL to a small .gguf file, e.g.:
 *   npx node-llama-cpp pull --dir ./models hf:bartowski/SmolLM2-135M-Instruct-GGUF:Q8_0
 */
const modelPath = process.env['LLM_TEST_MODEL']

describe.skipIf(!modelPath)('NodeLlamaEngine with a real model', () => {
  const turns: ChatTurn[] = [{ role: 'user', text: 'Write a long story about a cat.' }]

  async function loaded(): Promise<NodeLlamaEngine> {
    const engine = new NodeLlamaEngine()
    await engine.load(modelPath ?? '')
    return engine
  }

  it('streams chunks that add up to the returned text', async () => {
    const engine = await loaded()
    const chunks: string[] = []
    const result = await engine.generate(
      turns,
      { temperature: 0, maxTokens: 24 },
      (t) => chunks.push(t),
      new AbortController().signal
    )
    expect(chunks.length).toBeGreaterThan(0)
    expect(chunks.join('')).toBe(result.text)
    expect(result.tokens).toBeGreaterThan(0)
    expect(result.tokens).toBeLessThanOrEqual(24)
  }, 60_000)

  it('abort keeps the partial answer instead of rejecting', async () => {
    const engine = await loaded()
    const controller = new AbortController()
    let chunks = 0
    const result = await engine.generate(
      turns,
      { temperature: 0, maxTokens: 512 },
      () => {
        if (++chunks === 5) controller.abort()
      },
      controller.signal
    )
    expect(result.text.length).toBeGreaterThan(0)
    expect(result.tokens).toBeLessThan(512)
  }, 60_000)

  it('abort before the first chunk resolves with empty text', async () => {
    const engine = await loaded()
    const controller = new AbortController()
    controller.abort()
    const result = await engine.generate(
      turns,
      { temperature: 0, maxTokens: 64 },
      () => {},
      controller.signal
    )
    expect(result).toEqual({ text: '', tokens: 0 })
  }, 60_000)

  it('sends earlier turns as history', async () => {
    const engine = await loaded()
    const result = await engine.generate(
      [
        { role: 'user', text: 'My name is Alex.' },
        { role: 'assistant', text: 'Nice to meet you, Alex!' },
        { role: 'user', text: 'Say hello again.' }
      ],
      { temperature: 0, maxTokens: 16 },
      () => {},
      new AbortController().signal
    )
    expect(result.text.length).toBeGreaterThan(0)
  }, 60_000)
})

import type { ChatTurn, GenerateParams } from '../shared/protocol'
import type { LlmEngine } from './engine'

export interface FakeEngineOptions {
  /** Tokens to stream. Default: a short reply that quotes the last user message. */
  tokens?: string[]
  /** Pause before each token. Default 40 ms, slow enough to press Stop by hand. */
  delayMs?: number
  /** Index of the token at which `generate` rejects, to test failures. */
  failAt?: number
}

/** A scripted model for tests and for running the app without a model (`LLM_ENGINE=fake`). */
export class FakeEngine implements LlmEngine {
  private modelPath: string | null = null
  private readonly opts: FakeEngineOptions

  constructor(opts: FakeEngineOptions = {}) {
    this.opts = opts
  }

  async load(modelPath: string): Promise<void> {
    this.modelPath = modelPath
  }

  async generate(
    turns: ChatTurn[],
    params: GenerateParams,
    onChunk: (text: string) => void,
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number }> {
    if (this.modelPath === null) throw new Error('No model loaded')
    const tokens = this.opts.tokens ?? defaultReply(turns.at(-1)?.text ?? '')
    let text = ''
    let count = 0
    for (const [index, token] of tokens.entries()) {
      if (count >= params.maxTokens) break
      await sleep(this.opts.delayMs ?? 40, signal)
      if (signal.aborted) break
      if (index === this.opts.failAt) throw new Error('Fake engine failure')
      text += token
      count++
      onChunk(token)
    }
    return { text, tokens: count }
  }
}

function defaultReply(lastUserText: string): string[] {
  const reply =
    'This is the fake engine, not a real model. It streams one word at a time, ' +
    `so streaming and Stop can be tried without downloading anything. You wrote: "${lastUserText}".`
  return reply.split(/(?<= )/)
}

/** Waits `ms`, or less if the signal aborts first. Never rejects. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const done = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })
}

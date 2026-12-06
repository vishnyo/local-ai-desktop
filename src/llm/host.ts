import { parseLlmRequest, type GenerateRequest, type LlmEvent } from '../shared/protocol'
import type { LlmEngine } from './engine'

export interface LlmHost {
  /** Handles one raw message from the renderer port. Never throws; problems become `error` events. */
  handle(raw: unknown): void
  load(modelPath: string): Promise<void>
}

/**
 * Runs one generation at a time on `engine` and reports everything through `send`.
 * It knows nothing about Electron ports, so it is tested with plain functions.
 */
export function createLlmHost(engine: LlmEngine, send: (event: LlmEvent) => void): LlmHost {
  let loaded = false
  let active: { id: string; controller: AbortController } | null = null

  async function run(request: GenerateRequest): Promise<void> {
    const controller = new AbortController()
    active = { id: request.id, controller }
    const startedAt = performance.now()
    try {
      const result = await engine.generate(
        request.turns,
        request.params,
        (text) => send({ type: 'chunk', id: request.id, text }),
        controller.signal
      )
      send({
        type: 'done',
        id: request.id,
        reason: controller.signal.aborted ? 'stopped' : 'finished',
        text: result.text,
        stats: { tokens: result.tokens, ms: performance.now() - startedAt }
      })
    } catch (error) {
      send({
        type: 'error',
        id: request.id,
        code: 'generation-failed',
        message: error instanceof Error ? error.message : String(error)
      })
    } finally {
      active = null
    }
  }

  return {
    async load(modelPath) {
      loaded = false
      await engine.load(modelPath)
      loaded = true
    },

    handle(raw) {
      const request = parseLlmRequest(raw)
      if (!request) {
        send({ type: 'error', id: idOf(raw), code: 'invalid-request', message: 'Invalid request' })
        return
      }
      if (request.type === 'abort') {
        if (active?.id === request.id) active.controller.abort()
        return
      }
      if (!loaded) {
        send({ type: 'error', id: request.id, code: 'not-loaded', message: 'No model is loaded' })
        return
      }
      if (active) {
        send({
          type: 'error',
          id: request.id,
          code: 'busy',
          message: 'Another answer is being generated'
        })
        return
      }
      void run(request)
    }
  }
}

function idOf(raw: unknown): string {
  if (typeof raw === 'object' && raw !== null && 'id' in raw) {
    const { id } = raw
    if (typeof id === 'string' && id.length > 0) return id
  }
  return 'unknown'
}

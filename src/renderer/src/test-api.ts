import { vi } from 'vitest'
import type { DesktopApi } from '../../shared/api'
import type { GenerateRequest, LlmEvent, ModelStatus } from '../../shared/protocol'

/** A `window.api` for component tests: records calls and lets the test play the LLM process. */
export function installFakeApi(status: ModelStatus = { state: 'ready', modelPath: 'fake' }) {
  const requests: { request: Omit<GenerateRequest, 'type'>; onEvent: (e: LlmEvent) => void }[] = []
  const api = {
    versions: { electron: '45.6.1', chrome: '140.0', node: '24.0.0' },
    llm: {
      generate: vi.fn((request: Omit<GenerateRequest, 'type'>, onEvent: (e: LlmEvent) => void) => {
        requests.push({ request, onEvent })
      }),
      abort: vi.fn()
    },
    model: {
      onStatus: (listener: (s: ModelStatus) => void) => {
        listener(status)
        return () => {}
      },
      restart: vi.fn()
    }
  } satisfies DesktopApi
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  const last = () => {
    const r = requests.at(-1)
    if (!r) throw new Error('generate was not called')
    return r
  }
  return { api, requests, last }
}

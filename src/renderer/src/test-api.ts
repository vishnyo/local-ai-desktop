import { vi } from 'vitest'
import type { DesktopApi } from '../../shared/api'
import type { Chat } from '../../shared/chat'
import type { GenerateRequest, LlmEvent, ModelStatus } from '../../shared/protocol'

/** A `window.api` for component tests: records calls and lets the test play the LLM process. */
export function installFakeApi(
  status: ModelStatus = { state: 'ready', modelPath: 'fake' },
  savedChats: Chat[] = []
) {
  const requests: { request: Omit<GenerateRequest, 'type'>; onEvent: (e: LlmEvent) => void }[] = []
  const statusListeners = new Set<(s: ModelStatus) => void>()
  let currentStatus = status
  const disk = new Map(savedChats.map((c) => [c.id, c]))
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
        statusListeners.add(listener)
        listener(currentStatus)
        return () => statusListeners.delete(listener)
      },
      restart: vi.fn()
    },
    chats: {
      list: vi.fn(async () => [...disk.values()].sort((a, b) => b.updatedAt - a.updatedAt)),
      save: vi.fn(async (chat: Chat) => {
        disk.set(chat.id, chat)
      }),
      remove: vi.fn(async (id: string) => {
        disk.delete(id)
      })
    }
  } satisfies DesktopApi
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  const last = () => {
    const r = requests.at(-1)
    if (!r) throw new Error('generate was not called')
    return r
  }
  /** Plays main sending a new model status (e.g. a crash). */
  const setStatus = (next: ModelStatus) => {
    currentStatus = next
    for (const listener of statusListeners) listener(next)
  }
  return { api, requests, last, setStatus, disk }
}

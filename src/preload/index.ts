import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DesktopApi } from '../shared/api'
import { parseChat, type Chat } from '../shared/chat'
import {
  parseLlmEvent,
  parseModelStatus,
  type LlmEvent,
  type ModelStatus
} from '../shared/protocol'

/** Direct line to the LLM process. Main sends a new one on every page load and after a restart. */
let llmPort: IpcRendererEvent['ports'][number] | null = null
/** Callbacks of answers in progress, by request id. */
const pending = new Map<string, (event: LlmEvent) => void>()

function failPending(message: string): void {
  for (const [id, onEvent] of pending)
    onEvent({ type: 'error', id, code: 'generation-failed', message })
  pending.clear()
}

ipcRenderer.on('llm:port', (event) => {
  const [port] = event.ports
  if (!port) return
  failPending('The model process was restarted')
  llmPort?.close()
  llmPort = port
  port.onmessage = ({ data }: { data: unknown }) => {
    const llmEvent = parseLlmEvent(data)
    if (!llmEvent) return
    const onEvent = pending.get(llmEvent.id)
    if (!onEvent) return
    if (llmEvent.type !== 'chunk') pending.delete(llmEvent.id)
    onEvent(llmEvent)
  }
})

const statusListeners = new Set<(status: ModelStatus) => void>()
let lastStatus: ModelStatus = { state: 'none' }

function setStatus(raw: unknown): void {
  const status = parseModelStatus(raw)
  if (!status) return
  lastStatus = status
  if (status.state === 'crashed') failPending(status.message ?? 'The model process stopped')
  for (const listener of statusListeners) listener(status)
}

ipcRenderer.on('model:status', (_event, raw: unknown) => setStatus(raw))
void ipcRenderer.invoke('model:get-status').then(setStatus)

const api: DesktopApi = {
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  llm: {
    generate(request, onEvent) {
      if (!llmPort) {
        onEvent({
          type: 'error',
          id: request.id,
          code: 'not-loaded',
          message: 'The model process is not connected'
        })
        return
      }
      pending.set(request.id, onEvent)
      llmPort.postMessage({ type: 'generate', ...request })
    },
    abort(id) {
      llmPort?.postMessage({ type: 'abort', id })
    }
  },
  model: {
    onStatus(listener) {
      statusListeners.add(listener)
      listener(lastStatus)
      return () => statusListeners.delete(listener)
    },
    restart() {
      void ipcRenderer.invoke('model:restart')
    }
  },
  chats: {
    async list() {
      const raw: unknown = await ipcRenderer.invoke('chats:list')
      if (!Array.isArray(raw)) return []
      return raw.map(parseChat).filter((chat): chat is Chat => chat !== null)
    },
    async save(chat) {
      await ipcRenderer.invoke('chats:save', chat)
    },
    async remove(id) {
      await ipcRenderer.invoke('chats:remove', id)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)

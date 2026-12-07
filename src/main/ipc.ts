import type { IpcMainInvokeEvent } from 'electron'
import { isChatId, parseChat } from '../shared/chat'
import type { ModelStatus } from '../shared/protocol'
import type { ChatStore } from './chat-store'

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
/** `ipcMain.handle`, passed in so the handlers can be tested without Electron. */
export type HandleFn = (channel: string, listener: Listener) => void

interface Deps {
  handle: HandleFn
  /** Only the app's own window may call these. */
  isTrusted: (event: IpcMainInvokeEvent) => boolean
  chats: ChatStore
  llm: { getStatus(): ModelStatus; restart(): void }
}

/**
 * Every renderer → main call. Arguments come from the renderer, so they are checked here again
 * even though the preload sends well-formed values.
 */
export function registerIpc({ handle, isTrusted, chats, llm }: Deps): void {
  const trusted =
    (listener: (...args: unknown[]) => unknown): Listener =>
    (event, ...args) => {
      if (!isTrusted(event)) throw new Error('Not allowed')
      return listener(...args)
    }

  handle(
    'model:get-status',
    trusted(() => llm.getStatus())
  )
  handle(
    'model:restart',
    trusted(() => llm.restart())
  )

  handle(
    'chats:list',
    trusted(() => chats.list())
  )
  handle(
    'chats:save',
    trusted((raw) => {
      const chat = parseChat(raw)
      if (!chat) throw new Error('Invalid chat')
      return chats.save(chat)
    })
  )
  handle(
    'chats:remove',
    trusted((id) => {
      if (!isChatId(id)) throw new Error('Invalid chat id')
      return chats.remove(id)
    })
  )
}

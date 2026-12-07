import type { IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { Chat } from '../shared/chat'
import type { ChatStore } from './chat-store'
import { registerIpc, type HandleFn } from './ipc'

const trustedEvent = { sender: 'main-window' } as unknown as IpcMainInvokeEvent
const otherEvent = { sender: 'somewhere-else' } as unknown as IpcMainInvokeEvent

const chat: Chat = {
  schemaVersion: 1,
  id: 'c1',
  title: 'Hi',
  createdAt: 1,
  updatedAt: 1,
  messages: []
}

function setup() {
  const listeners = new Map<string, Parameters<HandleFn>[1]>()
  const chats = {
    list: vi.fn(async () => [chat]),
    save: vi.fn(async () => {}),
    remove: vi.fn(async () => {})
  } satisfies ChatStore
  const llm = { getStatus: vi.fn(() => ({ state: 'ready' as const })), restart: vi.fn() }
  registerIpc({
    handle: (channel, listener) => listeners.set(channel, listener),
    isTrusted: (event) => event === trustedEvent,
    chats,
    llm
  })
  const call = (channel: string, event: IpcMainInvokeEvent, ...args: unknown[]) => {
    const listener = listeners.get(channel)
    if (!listener) throw new Error(`no handler for ${channel}`)
    return listener(event, ...args)
  }
  return { listeners, chats, llm, call }
}

describe('registerIpc', () => {
  it('registers only the named channels', () => {
    expect([...setup().listeners.keys()].sort()).toEqual([
      'chats:list',
      'chats:remove',
      'chats:save',
      'model:get-status',
      'model:restart'
    ])
  })

  it('refuses every channel to a sender that is not the app window', () => {
    const { listeners, chats, llm, call } = setup()
    for (const channel of listeners.keys())
      expect(() => call(channel, otherEvent, chat)).toThrow('Not allowed')
    expect(chats.save).not.toHaveBeenCalled()
    expect(llm.restart).not.toHaveBeenCalled()
  })

  it('lists, saves and removes chats for the app window', async () => {
    const { chats, call } = setup()
    expect(await call('chats:list', trustedEvent)).toEqual([chat])
    await call('chats:save', trustedEvent, chat)
    expect(chats.save).toHaveBeenCalledWith(chat)
    await call('chats:remove', trustedEvent, 'c1')
    expect(chats.remove).toHaveBeenCalledWith('c1')
  })

  it('rejects a malformed chat or chat id before it reaches the disk', () => {
    const { chats, call } = setup()
    expect(() => call('chats:save', trustedEvent, { ...chat, schemaVersion: 2 })).toThrow(
      'Invalid chat'
    )
    expect(() => call('chats:save', trustedEvent, { ...chat, id: '../x' })).toThrow('Invalid chat')
    expect(() => call('chats:remove', trustedEvent, '../x')).toThrow('Invalid chat id')
    expect(() => call('chats:remove', trustedEvent, 42)).toThrow('Invalid chat id')
    expect(chats.save).not.toHaveBeenCalled()
    expect(chats.remove).not.toHaveBeenCalled()
  })

  it('reports model status and restarts the model process', () => {
    const { llm, call } = setup()
    expect(call('model:get-status', trustedEvent)).toEqual({ state: 'ready' })
    call('model:restart', trustedEvent)
    expect(llm.restart).toHaveBeenCalledOnce()
  })
})

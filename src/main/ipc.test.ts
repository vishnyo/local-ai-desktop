import type { IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { Chat } from '../shared/chat'
import type { ChatStore } from './chat-store'
import { registerIpc, type HandleFn } from './ipc'
import type { ModelFiles } from './model-files'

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
  const modelFiles = {
    catalog: vi.fn(async () => ({
      models: [],
      system: { totalRamBytes: 1, freeDiskBytes: 1 },
      downloadedIds: []
    })),
    download: vi.fn(async () => ({ ok: true as const })),
    cancelDownload: vi.fn(),
    pickFile: vi.fn(async () => null),
    rememberedModel: vi.fn(async () => undefined)
  } satisfies ModelFiles
  registerIpc({
    handle: (channel, listener) => listeners.set(channel, listener),
    isTrusted: (event) => event === trustedEvent,
    chats,
    llm,
    modelFiles
  })
  const call = (channel: string, event: IpcMainInvokeEvent, ...args: unknown[]) => {
    const listener = listeners.get(channel)
    if (!listener) throw new Error(`no handler for ${channel}`)
    return listener(event, ...args)
  }
  return { listeners, chats, llm, modelFiles, call }
}

describe('registerIpc', () => {
  it('registers only the named channels', () => {
    expect([...setup().listeners.keys()].sort()).toEqual([
      'chats:list',
      'chats:remove',
      'chats:save',
      'model:cancel-download',
      'model:catalog',
      'model:download',
      'model:get-status',
      'model:pick-file',
      'model:restart'
    ])
  })

  it('refuses every channel to a sender that is not the app window', () => {
    const { listeners, chats, llm, modelFiles, call } = setup()
    for (const channel of listeners.keys())
      expect(() => call(channel, otherEvent, chat)).toThrow('Not allowed')
    expect(chats.save).not.toHaveBeenCalled()
    expect(llm.restart).not.toHaveBeenCalled()
    expect(modelFiles.download).not.toHaveBeenCalled()
    expect(modelFiles.pickFile).not.toHaveBeenCalled()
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

  it('passes model choice calls to the model files', async () => {
    const { modelFiles, call } = setup()
    await call('model:catalog', trustedEvent)
    expect(modelFiles.catalog).toHaveBeenCalledOnce()
    expect(await call('model:download', trustedEvent, 'some-model')).toEqual({ ok: true })
    expect(modelFiles.download).toHaveBeenCalledWith('some-model')
    call('model:cancel-download', trustedEvent)
    expect(modelFiles.cancelDownload).toHaveBeenCalledOnce()
    await call('model:pick-file', trustedEvent)
    expect(modelFiles.pickFile).toHaveBeenCalledOnce()
  })

  it('rejects a model id that is not a string', () => {
    const { modelFiles, call } = setup()
    expect(() => call('model:download', trustedEvent, { id: 1 })).toThrow('Invalid model id')
    expect(modelFiles.download).not.toHaveBeenCalled()
  })
})

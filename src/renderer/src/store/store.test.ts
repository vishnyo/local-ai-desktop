import type { UnknownAction } from '@reduxjs/toolkit'
import { describe, expect, it, vi } from 'vitest'
import type { Chat } from '../../../shared/chat'
import type { ModelStatus } from '../../../shared/protocol'
import { installFakeApi } from '../test-api'
import {
  assistantChunkAppended,
  assistantFinished,
  chatCreated,
  chatSelected,
  chatsReducer,
  selectActiveChat,
  selectChats,
  userMessageAdded
} from './chatsSlice'
import { ended, generationReducer, started, stopRequested } from './generationSlice'
import {
  downloadEnded,
  downloadProgressed,
  downloadStarted,
  modelReducer,
  modelStatusChanged,
  selectShowSetup,
  setupClosed,
  setupOpened
} from './modelSlice'
import { connectStore, createAppStore } from './store'
import { deleteChat, newChat, sendMessage, stopGeneration } from './thunks'

const ready: ModelStatus = { state: 'ready', modelPath: 'fake' }
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(status: ModelStatus = ready, saved: Chat[] = []) {
  const fake = installFakeApi(status, saved)
  let n = 0
  let time = 1000
  const store = createAppStore({
    api: fake.api,
    newId: () => `id${++n}`,
    now: () => ++time,
    schedule: (callback) => callback()
  })
  connectStore(store, fake.api)
  const active = () => {
    const chat = selectActiveChat(store.getState())
    if (!chat) throw new Error('no active chat')
    return chat
  }
  return { fake, store, active }
}

describe('generation state machine', () => {
  const ids = { requestId: 'r1', chatId: 'c1', messageId: 'r1' }

  it('goes idle → generating → stopping → idle', () => {
    let s = generationReducer(undefined, started(ids))
    expect(s.status).toBe('generating')
    s = generationReducer(s, stopRequested())
    expect(s.status).toBe('stopping')
    s = generationReducer(s, ended({ requestId: 'r1', stats: { tokens: 3, ms: 30 } }))
    expect(s).toEqual({ status: 'idle', lastStats: { tokens: 3, ms: 30 } })
  })

  it('ignores Stop while idle and a second start while generating', () => {
    const idle = generationReducer(undefined, { type: 'init' })
    expect(generationReducer(idle, stopRequested())).toBe(idle)
    const busy = generationReducer(idle, started(ids))
    expect(generationReducer(busy, started({ ...ids, requestId: 'r2' }))).toBe(busy)
  })

  it('ignores the end of a request that is not the current one', () => {
    const busy = generationReducer(undefined, started(ids))
    expect(generationReducer(busy, ended({ requestId: 'other' }))).toBe(busy)
  })
})

describe('chats slice', () => {
  const create = (id: string) => chatCreated({ id, createdAt: 1 })
  const add = (chatId: string, text: string, assistantMessageId = 'a1') =>
    userMessageAdded({
      chatId,
      userMessageId: `u-${assistantMessageId}`,
      assistantMessageId,
      text,
      at: 2
    })

  it('titles a chat with the first 40 characters of its first user message', () => {
    let s = chatsReducer(undefined, create('c1'))
    s = chatsReducer(
      s,
      add('c1', '  What   is a\nlarge language model, and how does it run locally?')
    )
    s = chatsReducer(s, add('c1', 'Second question', 'a2'))
    expect(s.entities['c1']?.title).toBe('What is a large language model, and how ')
  })

  it('keeps streaming into the chat that asked after another chat is selected', () => {
    let s = chatsReducer(undefined, create('a'))
    s = chatsReducer(s, add('a', 'Hi'))
    s = chatsReducer(s, create('b'))
    s = chatsReducer(s, chatSelected('b'))
    s = chatsReducer(s, assistantChunkAppended({ chatId: 'a', messageId: 'a1', text: 'Hel' }))
    s = chatsReducer(s, assistantChunkAppended({ chatId: 'a', messageId: 'a1', text: 'lo' }))
    expect(s.activeId).toBe('b')
    expect(s.entities['a']?.messages[1]?.text).toBe('Hello')
    expect(s.entities['b']?.messages).toEqual([])
  })

  it('ends a message once; later chunks and a second finish change nothing', () => {
    let s = chatsReducer(undefined, create('c1'))
    s = chatsReducer(s, add('c1', 'Hi'))
    s = chatsReducer(
      s,
      assistantFinished({ chatId: 'c1', messageId: 'a1', status: 'stopped', text: 'Hel', at: 3 })
    )
    const after = chatsReducer(
      s,
      assistantChunkAppended({ chatId: 'c1', messageId: 'a1', text: 'x' })
    )
    expect(after).toBe(s)
    expect(
      chatsReducer(s, assistantFinished({ chatId: 'c1', messageId: 'a1', status: 'error', at: 4 }))
    ).toBe(s)
  })
})

describe('sendMessage', () => {
  it('creates a chat when there is none, sends the turn and streams the answer into it', async () => {
    const { fake, store, active } = setup()
    await settle()
    store.dispatch(sendMessage('  Hi  '))

    const { request, onEvent } = fake.last()
    expect(request).toMatchObject({ chatId: active().id, turns: [{ role: 'user', text: 'Hi' }] })
    expect(store.getState().generation).toMatchObject({ status: 'generating', chatId: active().id })

    onEvent({ type: 'chunk', id: request.id, text: 'Hel' })
    onEvent({ type: 'chunk', id: request.id, text: 'lo' })
    expect(active().messages[1]).toMatchObject({ text: 'Hello', status: 'streaming' })

    onEvent({
      type: 'done',
      id: request.id,
      reason: 'finished',
      text: 'Hello!',
      stats: { tokens: 2, ms: 100 }
    })
    expect(active().title).toBe('Hi')
    expect(active().messages.map((m) => [m.role, m.text, m.status])).toEqual([
      ['user', 'Hi', 'complete'],
      ['assistant', 'Hello!', 'complete']
    ])
    expect(store.getState().generation).toEqual({
      status: 'idle',
      lastStats: { tokens: 2, ms: 100 }
    })
  })

  it('sends earlier turns as history, without empty or failed answers', () => {
    const { fake, store } = setup()
    store.dispatch(sendMessage('One'))
    fake.last().onEvent({
      type: 'done',
      id: fake.last().request.id,
      reason: 'stopped',
      text: '',
      stats: { tokens: 0, ms: 1 }
    })
    store.dispatch(sendMessage('Two'))
    fake.last().onEvent({
      type: 'error',
      id: fake.last().request.id,
      code: 'generation-failed',
      message: 'boom'
    })
    store.dispatch(sendMessage('Three'))
    expect(fake.last().request.turns).toEqual([
      { role: 'user', text: 'One' },
      { role: 'user', text: 'Two' },
      { role: 'user', text: 'Three' }
    ])
  })

  it('does nothing while no model is ready or another answer is in progress', () => {
    const { fake, store } = setup({ state: 'loading' })
    store.dispatch(sendMessage('Hi'))
    expect(fake.api.llm.generate).not.toHaveBeenCalled()

    store.dispatch(modelStatusChanged(ready))
    store.dispatch(sendMessage('Hi'))
    store.dispatch(sendMessage('Again'))
    expect(fake.api.llm.generate).toHaveBeenCalledOnce()
  })

  it('Stop aborts the request and keeps the partial answer', () => {
    const { fake, store, active } = setup()
    store.dispatch(sendMessage('Tell me a story'))
    const { request, onEvent } = fake.last()
    onEvent({ type: 'chunk', id: request.id, text: 'Once' })

    store.dispatch(stopGeneration())
    expect(fake.api.llm.abort).toHaveBeenCalledWith(request.id)
    expect(store.getState().generation.status).toBe('stopping')

    onEvent({
      type: 'done',
      id: request.id,
      reason: 'stopped',
      text: 'Once',
      stats: { tokens: 1, ms: 5 }
    })
    expect(active().messages[1]).toMatchObject({ text: 'Once', status: 'stopped' })
    expect(store.getState().generation.status).toBe('idle')
  })

  it('Stop before the first chunk leaves an empty stopped answer', () => {
    const { fake, store, active } = setup()
    store.dispatch(sendMessage('Hi'))
    store.dispatch(stopGeneration())
    const { request, onEvent } = fake.last()
    onEvent({
      type: 'done',
      id: request.id,
      reason: 'stopped',
      text: '',
      stats: { tokens: 0, ms: 1 }
    })
    expect(active().messages[1]).toMatchObject({ text: '', status: 'stopped' })
    expect(store.getState().generation.status).toBe('idle')
  })

  it('a model crash mid-answer turns the answer into an error and frees the chat', async () => {
    const { fake, store, active } = setup()
    store.dispatch(sendMessage('Hi'))
    const { request, onEvent } = fake.last()
    onEvent({ type: 'chunk', id: request.id, text: 'Hal' })

    fake.setStatus({ state: 'crashed', message: 'exit code 9' })
    expect(active().messages[1]).toMatchObject({
      text: 'Hal',
      status: 'error',
      error: 'exit code 9'
    })
    expect(store.getState().generation.status).toBe('idle')

    // The preload also fails the pending request; that must not change the message again.
    onEvent({ type: 'error', id: request.id, code: 'generation-failed', message: 'restarted' })
    expect(active().messages[1]).toMatchObject({ error: 'exit code 9' })
    await settle()
    expect(fake.disk.get(active().id)?.messages[1]).toMatchObject({ status: 'error' })
  })
})

describe('persistence', () => {
  const chat = (id: string, updatedAt: number): Chat => ({
    schemaVersion: 1,
    id,
    title: id,
    createdAt: 1,
    updatedAt,
    messages: []
  })

  it('loads saved chats newest first and opens the newest', async () => {
    const { store } = setup(ready, [chat('old', 1), chat('new', 5)])
    await settle()
    expect(selectChats(store.getState()).map((c) => c.id)).toEqual(['new', 'old'])
    expect(store.getState().chats.activeId).toBe('new')
  })

  it('keeps a chat started before the saved chats finished loading', async () => {
    const { store, active } = setup(ready, [chat('saved', 1)])
    store.dispatch(sendMessage('Quick question'))
    const started = active().id
    await settle()
    expect(selectChats(store.getState()).map((c) => c.id)).toEqual([started, 'saved'])
    expect(active().id).toBe(started)
  })

  it('saves a chat when it is created and when an answer ends, never per chunk', async () => {
    const { fake, store, active } = setup()
    await settle()
    store.dispatch(newChat())
    await settle()
    expect(fake.api.chats.save).toHaveBeenCalledTimes(1)

    store.dispatch(sendMessage('Hi'))
    const { request, onEvent } = fake.last()
    for (const text of ['a', 'b', 'c']) onEvent({ type: 'chunk', id: request.id, text })
    await settle()
    expect(fake.api.chats.save).toHaveBeenCalledTimes(1)

    onEvent({
      type: 'done',
      id: request.id,
      reason: 'finished',
      text: 'abc',
      stats: { tokens: 3, ms: 9 }
    })
    await settle()
    expect(fake.api.chats.save).toHaveBeenCalledTimes(2)
    expect(fake.disk.get(active().id)).toMatchObject({
      title: 'Hi',
      messages: [{ text: 'Hi' }, { text: 'abc', status: 'complete' }]
    })
  })

  it('never writes an answer that is still streaming', async () => {
    const { fake, store } = setup()
    store.dispatch(sendMessage('Hi'))
    await settle()
    const [chat] = [...fake.disk.values()]
    expect(chat?.messages).toEqual([])
  })

  it('deletes the file of a removed chat, but not the chat that is answering', async () => {
    const { fake, store, active } = setup()
    store.dispatch(sendMessage('Hi'))
    const busy = active().id
    store.dispatch(deleteChat(busy))
    expect(active().id).toBe(busy)

    store.dispatch(newChat())
    const idle = active().id
    store.dispatch(deleteChat(idle))
    await settle()
    expect(fake.api.chats.remove).toHaveBeenCalledWith(idle)
    expect(fake.api.chats.remove).not.toHaveBeenCalledWith(busy)
    expect(store.getState().chats.activeId).toBe(busy)
  })

  it('keeps the app working when saving fails', async () => {
    const { fake, store } = setup()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.api.chats.save.mockRejectedValueOnce(new Error('disk full'))
    store.dispatch(newChat())
    await settle()
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('Could not save chat'),
      expect.any(Error)
    )
    store.dispatch(newChat())
    await settle()
    expect(fake.api.chats.save).toHaveBeenCalledTimes(2)
    error.mockRestore()
  })
})

describe('model slice', () => {
  it('follows one download at a time and ignores progress of another one', () => {
    let s = modelReducer(undefined, downloadStarted('a'))
    expect(s.download).toEqual({ id: 'a', done: 0, total: 0 })
    expect(modelReducer(s, downloadStarted('b'))).toBe(s)
    expect(modelReducer(s, downloadProgressed({ id: 'b', done: 1, total: 2 }))).toBe(s)
    s = modelReducer(s, downloadProgressed({ id: 'a', done: 1, total: 2 }))
    expect(s.download).toEqual({ id: 'a', done: 1, total: 2 })
    s = modelReducer(s, downloadEnded({ ok: false, reason: 'failed', message: 'boom' }))
    expect(s.download).toBeNull()
    expect(s.downloadError).toEqual({ reason: 'failed', message: 'boom' })
  })

  it('shows the setup screen without a model, while downloading, or when opened', () => {
    const show = (status: ModelStatus, ...actions: UnknownAction[]) =>
      selectShowSetup({
        model: actions.reduce(modelReducer, modelReducer(undefined, modelStatusChanged(status)))
      })
    expect(show({ state: 'none' })).toBe(true)
    expect(show({ state: 'error', message: 'bad file' })).toBe(true)
    expect(show({ state: 'none' }, setupClosed())).toBe(false)
    expect(show(ready)).toBe(false)
    expect(show(ready, setupOpened())).toBe(true)
    expect(show(ready, downloadStarted('a'))).toBe(true)
    // Choosing a model (it starts loading) closes the screen again.
    expect(show(ready, setupOpened(), modelStatusChanged({ state: 'loading' }))).toBe(false)
  })
})

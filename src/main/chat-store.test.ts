import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat } from '../shared/chat'
import { createChatStore } from './chat-store'

function chat(id: string, updatedAt = 1): Chat {
  return {
    schemaVersion: 1,
    id,
    title: `Chat ${id}`,
    createdAt: 1,
    updatedAt,
    messages: [{ id: 'm1', role: 'user', text: 'Hi', createdAt: 1, status: 'complete' }]
  }
}

describe('createChatStore', () => {
  let dir: string

  beforeEach(async () => {
    dir = join(await mkdtemp(join(tmpdir(), 'chat-store-')), 'chats')
  })
  afterEach(async () => {
    await rm(join(dir, '..'), { recursive: true, force: true })
  })

  it('lists nothing before the folder exists', async () => {
    expect(await createChatStore(dir).list()).toEqual([])
  })

  it('saves a chat and lists it back, newest first', async () => {
    const store = createChatStore(dir)
    await store.save(chat('a', 1))
    await store.save(chat('b', 5))
    expect(await store.list()).toEqual([chat('b', 5), chat('a', 1)])
  })

  it('overwrites through a temp file and leaves no temp file behind', async () => {
    const store = createChatStore(dir)
    await store.save(chat('a', 1))
    await store.save({ ...chat('a', 2), title: 'Renamed' })
    expect(await readdir(dir)).toEqual(['a.json'])
    expect((await store.list())[0]?.title).toBe('Renamed')
  })

  it('skips damaged, unknown-version and misnamed files and loads the rest', async () => {
    const onSkip = vi.fn()
    const store = createChatStore(dir, onSkip)
    await store.save(chat('good'))
    await writeFile(join(dir, 'broken.json'), '{ not json')
    await writeFile(
      join(dir, 'future.json'),
      JSON.stringify({ ...chat('future'), schemaVersion: 2 })
    )
    await writeFile(join(dir, 'other.json'), JSON.stringify(chat('elsewhere')))
    await writeFile(join(dir, 'notes.txt'), 'ignored')

    expect((await store.list()).map((c) => c.id)).toEqual(['good'])
    expect(onSkip.mock.calls.map(([file]) => file).sort()).toEqual([
      'broken.json',
      'future.json',
      'other.json'
    ])
  })

  it('removes a chat, and removing a missing one is not an error', async () => {
    const store = createChatStore(dir)
    await store.save(chat('a'))
    await store.remove('a')
    await store.remove('a')
    expect(await store.list()).toEqual([])
  })

  it('rejects ids that could escape the folder', async () => {
    const store = createChatStore(dir)
    for (const id of ['../evil', 'a/b', 'a\\b', '..', ''])
      await expect(store.remove(id)).rejects.toThrow('Invalid chat id')
    await expect(store.save(chat('../evil'))).rejects.toThrow('Invalid chat id')
  })
})

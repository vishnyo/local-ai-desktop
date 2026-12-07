/**
 * The chat base with real Autobase instances in temp folders, linked by direct replication streams.
 * No network.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Corestore from 'corestore'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Chat, Message } from '../shared/chat'
import { autobaseForTest, getLocalWriterKey, openChatBase, type ChatBase } from './chat-base'
import { readMessages } from './ops'

const ACK_INTERVAL = 100
const WAIT_MS = 10_000
vi.setConfig({ testTimeout: 30_000 })

interface Peer {
  name: string
  store: Corestore
  base: ChatBase
  closed: boolean
}

interface Link {
  a: Peer
  b: Peer
  destroy(): void
}

let root = ''
let peers: Peer[] = []
let links: Link[] = []

afterEach(async () => {
  for (const link of links) link.destroy()
  links = []
  for (const peer of peers) await closePeer(peer)
  peers = []
  if (root) await rm(root, { recursive: true, force: true })
  root = ''
})

async function folder(name: string): Promise<string> {
  if (!root) root = await mkdtemp(join(tmpdir(), 'chat-base-'))
  return join(root, name)
}

const hex = (key: Buffer): string => key.toString('hex')

async function closePeer(peer: Peer): Promise<void> {
  if (peer.closed) return
  peer.closed = true
  await peer.base.close()
  await peer.store.close()
}

async function createPeer(name: string): Promise<Peer> {
  const store = new Corestore(await folder(name))
  const base = await openChatBase(store, {
    key: null,
    device: { name, swarmKey: swarmKeyOf(name) },
    ackInterval: ACK_INTERVAL
  })
  const peer = { name, store, base, closed: false }
  peers.push(peer)
  return peer
}

/** Opens a new device for `inviter`'s base, has `inviter` add it, and waits until it can write. */
async function joinPeer(name: string, inviter: Peer): Promise<Peer> {
  const store = new Corestore(await folder(name))
  const writerKey = await getLocalWriterKey(store)
  const base = await openChatBase(store, {
    key: inviter.base.key,
    encryptionKey: inviter.base.encryptionKey,
    ackInterval: ACK_INTERVAL
  })
  expect(base.localWriterKey.equals(writerKey)).toBe(true)
  expect(base.writable).toBe(false)
  const peer = { name, store, base, closed: false }
  peers.push(peer)
  for (const other of alive()) if (other !== peer) link(other, peer)
  await inviter.base.addDevice({ writerKey: hex(writerKey), name, swarmKey: swarmKeyOf(name) })
  await waitFor(`${name} writable`, () => peer.base.writable)
  return peer
}

function swarmKeyOf(name: string): string {
  return name.charCodeAt(0).toString(16).padStart(2, '0').repeat(32)
}

function alive(): Peer[] {
  return peers.filter((peer) => !peer.closed)
}

function link(a: Peer, b: Peer): void {
  const s1 = a.base.replicate(true)
  const s2 = b.base.replicate(false)
  s1.on('error', () => {})
  s2.on('error', () => {})
  s1.pipe(s2).pipe(s1)
  links.push({
    a,
    b,
    destroy() {
      s1.destroy()
      s2.destroy()
    }
  })
}

function unlinkAll(peer: Peer): void {
  for (const l of links.filter((l) => l.a === peer || l.b === peer)) l.destroy()
  links = links.filter((l) => l.a !== peer && l.b !== peer)
}

async function waitFor(label: string, check: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_MS
  for (;;) {
    for (const peer of alive()) await peer.base.update()
    if (await check()) return
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** Waits until every live peer has the same chats and deletions as `peer`. */
async function waitForSameView(label: string): Promise<void> {
  await waitFor(label, async () => {
    const [first, ...rest] = alive()
    if (!first) return true
    const expected = JSON.stringify(await viewOf(first))
    for (const peer of rest) if (JSON.stringify(await viewOf(peer)) !== expected) return false
    return true
  })
}

async function viewOf(peer: Peer): Promise<unknown> {
  return { chats: await peer.base.chats(), devices: await peer.base.devices() }
}

function message(id: string, role: Message['role'], createdAt: number): Message {
  return { id, role, text: `text of ${id}`, createdAt, status: 'complete' }
}

function chat(id: string, messages: Message[], over: Partial<Chat> = {}): Chat {
  return {
    schemaVersion: 1,
    id,
    title: `title of ${id}`,
    createdAt: 1000,
    updatedAt: 1000,
    messages,
    ...over
  }
}

async function chatIds(peer: Peer): Promise<string[]> {
  return (await peer.base.chats()).map((c) => c.id)
}

async function localLength(peer: Peer): Promise<number> {
  const core = peer.store.get({ key: peer.base.localWriterKey })
  await core.ready()
  const length = core.length
  await core.close()
  return length
}

describe('openChatBase', () => {
  it('creates an encrypted base with this device as its only device', async () => {
    const a = await createPeer('A')
    expect(a.base.writable).toBe(true)
    expect(a.base.key).toHaveLength(32)
    expect(a.base.discoveryKey).toHaveLength(32)
    expect(a.base.encryptionKey).toHaveLength(32)
    expect(await a.base.devices()).toEqual([
      { writerKey: hex(a.base.localWriterKey), name: 'A', swarmKey: swarmKeyOf('A') }
    ])
    expect(await a.base.chats()).toEqual([])
  })

  it('adds a device once, with lowercase keys, even when asked twice', async () => {
    const a = await createPeer('A')
    const store = new Corestore(await folder('B'))
    const writerKey = hex(await getLocalWriterKey(store))
    await store.close()
    const device = { writerKey: writerKey.toUpperCase(), name: 'B', swarmKey: 'AB'.repeat(32) }
    await a.base.addDevice(device)
    await a.base.addDevice(device)
    await a.base.update()
    expect(await a.base.devices()).toEqual([
      { writerKey: hex(a.base.localWriterKey), name: 'A', swarmKey: swarmKeyOf('A') },
      { writerKey, name: 'B', swarmKey: 'ab'.repeat(32) }
    ])
  })
})

describe('chats in the base', () => {
  it('merges offline writes from two devices, every message once', async () => {
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    unlinkAll(b)

    await a.base.saveLocalChat(
      chat('shared', [message('a1', 'user', 1), message('a2', 'assistant', 2)])
    )
    await a.base.saveLocalChat(chat('only-a', [message('x1', 'user', 5)]))
    await b.base.saveLocalChat(
      chat('shared', [message('b1', 'user', 3), message('b2', 'assistant', 4)])
    )
    await b.base.saveLocalChat(chat('only-b', [message('y1', 'user', 6)]))

    link(a, b)
    await waitForSameView('both views equal')

    const chats = await a.base.chats()
    expect(chats.map((c) => c.id)).toEqual(['only-a', 'only-b', 'shared'])
    expect(chats.find((c) => c.id === 'shared')?.messages.map((m) => m.id)).toEqual([
      'a1',
      'a2',
      'b1',
      'b2'
    ])
    expect(await b.base.chats()).toEqual(chats)
  })

  it('puts a question before its answer when both have the same time', async () => {
    const a = await createPeer('A')
    // The answer's id sorts first, so only the role can put the question first.
    const saved = chat('c', [
      message('z-question', 'user', 50),
      message('a-answer', 'assistant', 50)
    ])
    await a.base.saveLocalChat({ ...saved, messages: [...saved.messages].reverse() })
    await a.base.update()
    expect(await a.base.chats()).toEqual([saved])
  })

  it('keeps a chat deleted when a late put-chat and add-message arrive from another device', async () => {
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    await a.base.saveLocalChat(chat('c', [message('m1', 'user', 1)]))
    await waitFor('B has the chat', async () => (await chatIds(b)).includes('c'))
    unlinkAll(b)

    await a.base.deleteChat('c')
    await b.base.saveLocalChat(
      chat('c', [message('m1', 'user', 1), message('m2', 'assistant', 2)], {
        title: 'renamed',
        updatedAt: 9999
      })
    )

    link(a, b)
    await waitFor('B sees the delete', () => b.base.isDeleted('c'))
    await waitForSameView('both views equal')
    for (const peer of [a, b]) {
      expect(await peer.base.isDeleted('c')).toBe(true)
      expect(await peer.base.chats()).toEqual([])
    }
  })

  it('ignores put-chat and add-message written after the delete was seen', async () => {
    // Concurrent ops are ordered by writer key, so the test above may apply B's ops before the delete.
    // Here B appends only after it has the delete, so its ops come after it on every device.
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    await a.base.saveLocalChat(chat('c', [message('m1', 'user', 1)]))
    await waitFor('B has the chat', async () => (await chatIds(b)).includes('c'))
    await a.base.deleteChat('c')
    await waitFor('B sees the delete', () => b.base.isDeleted('c'))
    await waitForSameView('both views equal')
    const devices = await a.base.devices()

    const raw = autobaseForTest(b.base)
    await raw.append({ type: 'put-chat', id: 'c', title: 'back', createdAt: 1, updatedAt: 9999 })
    await raw.append({ type: 'add-message', chatId: 'c', message: message('m2', 'user', 2) })
    await b.base.saveLocalChat(chat('marker', []))
    await waitFor('A has the marker', async () => (await chatIds(a)).includes('marker'))
    await waitForSameView('both views equal')

    for (const peer of [a, b]) {
      expect(await peer.base.isDeleted('c')).toBe(true)
      expect(await chatIds(peer)).toEqual(['marker'])
      expect(await readMessages(autobaseForTest(peer.base).view, 'c')).toEqual([])
      expect(await peer.base.devices()).toEqual(devices)
    }
  })

  it('takes the title with the latest updatedAt, ties broken by writer key', async () => {
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    unlinkAll(b)

    await a.base.saveLocalChat(chat('newer', [], { title: 'from A', updatedAt: 2000 }))
    await b.base.saveLocalChat(chat('newer', [], { title: 'from B', updatedAt: 1500 }))
    await a.base.saveLocalChat(chat('tie', [], { title: 'from A', updatedAt: 3000 }))
    await b.base.saveLocalChat(chat('tie', [], { title: 'from B', updatedAt: 3000 }))

    link(a, b)
    await waitForSameView('both views equal')

    const tieWinner = hex(a.base.localWriterKey) > hex(b.base.localWriterKey) ? 'from A' : 'from B'
    const titles = Object.fromEntries((await a.base.chats()).map((c) => [c.id, c.title]))
    expect(titles).toEqual({ newer: 'from A', tie: tieWinner })
  })

  it('skips an invalid op and leaves the view unchanged', async () => {
    const a = await createPeer('A')
    await a.base.saveLocalChat(chat('c', [message('m1', 'user', 1)]))
    await a.base.update()
    const before = await viewOf(a)

    const raw = autobaseForTest(a.base)
    await raw.append({ type: 'nope' })
    await raw.append({ type: 'put-chat', id: 'bad/id', title: 't', createdAt: 1, updatedAt: 1 })
    await raw.append({ type: 'add-message', chatId: 'c', message: { id: 'm2', role: 'robot' } })
    await raw.append({ type: 'delete-chat', chatId: '../c', at: 1 })
    await raw.append({ type: 'add-device', writerKey: 'zz', name: 'X', swarmKey: 'zz' })
    await raw.append('just a string')
    await a.base.update()

    expect(await viewOf(a)).toEqual(before)
    expect(await a.base.isDeleted('bad/id')).toBe(false)

    // the base still applies valid ops afterwards
    await a.base.saveLocalChat(chat('d', []))
    await a.base.update()
    expect(await chatIds(a)).toEqual(['c', 'd'])
  })

  it('appends nothing when the same chat is saved twice', async () => {
    const a = await createPeer('A')
    const saved = chat('c', [message('m1', 'user', 1), message('m2', 'assistant', 2)])
    await a.base.saveLocalChat(saved)
    await a.base.update()
    const length = await localLength(a)
    await a.base.saveLocalChat(saved)
    await a.base.update()
    expect(await localLength(a)).toBe(length)

    // a new message only appends that message
    await a.base.saveLocalChat({
      ...saved,
      messages: [...saved.messages, message('m3', 'user', 3)]
    })
    expect(await localLength(a)).toBe(length + 1)
  })

  it('keeps a chat deleted when a device that was away saves it again', async () => {
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    const old = chat('c', [message('m1', 'user', 1)])
    await b.base.saveLocalChat(old)
    await waitFor('A has the chat', async () => (await chatIds(a)).includes('c'))
    unlinkAll(b)
    await closePeer(b)

    await a.base.deleteChat('c')

    // B comes back with its old chat file and saves it at once
    const store = new Corestore(await folder('B'))
    const again = await openChatBase(store, {
      key: a.base.key,
      encryptionKey: a.base.encryptionKey,
      ackInterval: ACK_INTERVAL
    })
    const back = { name: 'B', store, base: again, closed: false }
    peers.push(back)
    link(a, back)
    await back.base.saveLocalChat({ ...old, messages: [...old.messages, message('m2', 'user', 2)] })

    await waitFor('B sees the delete', () => back.base.isDeleted('c'))
    await back.base.saveLocalChat(old)
    await waitForSameView('both views equal')
    for (const peer of [a, back]) {
      expect(await peer.base.isDeleted('c')).toBe(true)
      expect(await peer.base.chats()).toEqual([])
    }
  })
})

describe('removing devices', () => {
  it('ignores ops from a removed writer, and a removed device cannot be added again', async () => {
    // Two devices, B removes the first one (A). Autobase can't remove its last indexer, so A stays a
    // writer inside Autobase, but it is off the device list and its ops change nothing.
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    const aKey = hex(a.base.localWriterKey)
    const aDevice = (await a.base.devices())[0]
    if (!aDevice) throw new Error('A is missing from its own devices')

    await b.base.removeDevice(aKey.toUpperCase())
    await waitFor('A sees its removal', async () => (await a.base.devices()).length === 1)
    expect(await a.base.devices()).toEqual(await b.base.devices())
    expect((await b.base.devices()).map((d) => d.writerKey)).toEqual([hex(b.base.localWriterKey)])
    expect(a.base.writable).toBe(true)

    await a.base.saveLocalChat(chat('from-a', [message('m1', 'user', 1)]))
    await a.base.addDevice({ writerKey: 'cd'.repeat(32), name: 'C', swarmKey: 'cd'.repeat(32) })
    await b.base.addDevice(aDevice)
    await b.base.saveLocalChat(chat('from-b', []))
    await waitFor('A has the chat from B', async () => (await chatIds(a)).includes('from-b'))
    await waitForSameView('both views equal')

    expect(await chatIds(b)).toEqual(['from-b'])
    expect((await b.base.devices()).map((d) => d.name)).toEqual(['B'])

    // A was demoted while online, so B alone confirms from here on
    unlinkAll(a)
    await closePeer(a)
    await b.base.saveLocalChat(chat('after-a', []))
    const raw = autobaseForTest(b.base)
    const target = raw.length
    await waitFor('B confirms alone', () => raw.signedLength >= target)
  })

  it('ignores removing the last device, so the base keeps an indexer', async () => {
    const a = await createPeer('A')
    const devices = await a.base.devices()
    await a.base.removeDevice(hex(a.base.localWriterKey))
    await a.base.update()
    expect(await a.base.devices()).toEqual(devices)

    await a.base.saveLocalChat(chat('after', []))
    await a.base.update()
    expect(await chatIds(a)).toEqual(['after'])
    const raw = autobaseForTest(a.base)
    const target = raw.length
    await waitFor('A still confirms', () => raw.signedLength >= target)
  })

  it('removes a lost device of three, and a new device catches up', async () => {
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    const c = await joinPeer('C', a)
    for (const peer of [a, b, c]) await peer.base.saveLocalChat(chat(`${peer.name}1`, []))
    await waitForSameView('three views equal')
    expect(await chatIds(a)).toEqual(['A1', 'B1', 'C1'])

    unlinkAll(c)
    await closePeer(c)
    await b.base.removeDevice(hex(c.base.localWriterKey))
    await a.base.saveLocalChat(chat('A2', []))
    await b.base.saveLocalChat(chat('B2', []))
    await waitFor('A sees the removal', async () => (await a.base.devices()).length === 2)
    await waitForSameView('A and B equal')

    // the removal went through Autobase: confirmation keeps moving
    const raw = autobaseForTest(b.base)
    const removedAt = raw.length
    await waitFor('confirmed past the removal', () => raw.signedLength >= removedAt)

    const d = await joinPeer('D', b)
    await d.base.saveLocalChat(chat('D1', []))
    await waitForSameView('A, B and D equal')
    expect(await chatIds(d)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'D1'])
    expect((await d.base.devices()).map((x) => x.name)).toEqual(['A', 'B', 'D'])
  })

  it('blocks the first of two devices when it is lost, and the other one keeps going', async () => {
    const a = await createPeer('A')
    const b = await joinPeer('B', a)
    await a.base.saveLocalChat(chat('A1', []))
    await b.base.saveLocalChat(chat('B1', []))
    await waitForSameView('two views equal')

    unlinkAll(a)
    await closePeer(a)
    await b.base.removeDevice(hex(a.base.localWriterKey))
    await b.base.saveLocalChat(chat('B2', []))
    await waitFor('A is off the list', async () => (await b.base.devices()).length === 1)
    expect((await b.base.devices()).map((x) => x.name)).toEqual(['B'])

    const d = await joinPeer('D', b)
    await d.base.saveLocalChat(chat('D1', []))
    await waitForSameView('B and D equal')
    expect(await chatIds(d)).toEqual(['A1', 'B1', 'B2', 'D1'])
    expect((await d.base.devices()).map((x) => x.name)).toEqual(['B', 'D'])
  })
})

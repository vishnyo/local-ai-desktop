import { describe, expect, it } from 'vitest'
import type { Chat } from './chat'
import { parseSyncEvent, parseSyncRequest } from './sync-protocol'

const KEY = 'ab'.repeat(32)
const chat: Chat = {
  schemaVersion: 1,
  id: 'chat-1',
  title: 'Hello',
  createdAt: 1,
  updatedAt: 2,
  messages: [{ id: 'm1', role: 'user', text: 'hi', createdAt: 1, status: 'complete' }]
}

describe('parseSyncRequest', () => {
  it.each([
    { type: 'start', dataDir: '/data', deviceName: 'Laptop', encryptionKey: null },
    { type: 'start', dataDir: '/data', deviceName: 'Laptop', encryptionKey: KEY },
    { type: 'start', dataDir: '/data', deviceName: 'Laptop', encryptionKey: KEY.toUpperCase() },
    { type: 'join', dataDir: '/data', deviceName: 'Phone', code: 'yryonyeb'.repeat(14) },
    { type: 'create-invite' },
    { type: 'remove-device', writerKey: KEY },
    { type: 'local-chat', chat },
    { type: 'local-delete', chatId: 'chat-1' },
    { type: 'leave' }
  ])('round-trips %j', (request) => {
    expect(parseSyncRequest(request)).toEqual(request)
  })

  it.each([
    ['an unknown type', { type: 'explode' }],
    ['a non-object', 'start'],
    ['a chat id with a slash', { type: 'local-delete', chatId: '../x' }],
    ['a malformed chat', { type: 'local-chat', chat: { ...chat, id: 'a/b' } }],
    ['a non-hex writerKey', { type: 'remove-device', writerKey: 'zz'.repeat(32) }],
    ['a short writerKey', { type: 'remove-device', writerKey: 'ab' }],
    ['an empty code', { type: 'join', dataDir: '/d', deviceName: 'P', code: '' }],
    ['a blank code', { type: 'join', dataDir: '/d', deviceName: 'P', code: '   ' }],
    ['an empty dataDir', { type: 'start', dataDir: '', deviceName: 'L', encryptionKey: null }],
    ['an empty deviceName', { type: 'start', dataDir: '/d', deviceName: '', encryptionKey: null }],
    ['a bad encryptionKey', { type: 'start', dataDir: '/d', deviceName: 'L', encryptionKey: 'abc' }]
  ])('rejects %s', (_name, raw) => {
    expect(parseSyncRequest(raw)).toBeNull()
  })
})

describe('parseSyncEvent', () => {
  const device = { writerKey: KEY, name: 'Laptop', thisDevice: true, online: true }
  it.each([
    { type: 'status', status: { state: 'off' } },
    { type: 'status', status: { state: 'starting' } },
    { type: 'status', status: { state: 'joining' } },
    { type: 'status', status: { state: 'on', devices: [device] } },
    { type: 'status', status: { state: 'removed' } },
    { type: 'status', status: { state: 'error', message: 'boom' } },
    { type: 'base-key', encryptionKey: KEY },
    { type: 'invite', code: 'abc', expiresAt: 1700000000000 },
    { type: 'chat', chat },
    { type: 'chat-deleted', chatId: 'chat-1' },
    { type: 'left' },
    { type: 'error', message: 'boom' }
  ])('round-trips %j', (event) => {
    expect(parseSyncEvent(event)).toEqual(event)
  })

  it.each([
    ['an unknown type', { type: 'nope' }],
    ['an unknown status state', { type: 'status', status: { state: 'weird' } }],
    [
      'a device with a bad key',
      { type: 'status', status: { state: 'on', devices: [{ ...device, writerKey: 'x' }] } }
    ],
    ['a chat id with a slash', { type: 'chat-deleted', chatId: 'a/b' }],
    ['a malformed chat', { type: 'chat', chat: { id: 'x' } }],
    ['a non-hex base key', { type: 'base-key', encryptionKey: 'g'.repeat(64) }],
    ['an empty invite code', { type: 'invite', code: '', expiresAt: 1 }],
    ['a negative expiresAt', { type: 'invite', code: 'abc', expiresAt: -1 }]
  ])('rejects %s', (_name, raw) => {
    expect(parseSyncEvent(raw)).toBeNull()
  })
})

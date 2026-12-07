/**
 * The chat base: one Autobase shared by a user's devices, with a Hyperbee view built by `applyOps`.
 * Local chats go in as operations (only what the view lacks), and chats and devices are read back
 * from the view. No networking here: `replicate` is handed a stream by the caller.
 */
import Autobase from 'autobase'
import type Corestore from 'corestore'
import type { ReplicationStream } from 'corestore'
import Hyperbee from 'hyperbee'
import type { Chat } from '../shared/chat'
import {
  applyOps,
  isDeleted,
  readChatIds,
  readChatRecord,
  readDevices,
  readMessages,
  titleWins,
  toSyncOp,
  type Device,
  type SyncOp
} from './ops'

export type { Device, SyncOp } from './ops'

export type OpenChatBaseOptions = (
  | {
      /** Creates a new encrypted base, with this device as its first device. */
      key: null
      device: { name: string; swarmKey: string }
    }
  | { key: Buffer; encryptionKey: Buffer }
) & {
  /** How often Autobase acks, in ms. Leave it out for Autobase's default. */
  ackInterval?: number
}

export interface ChatBase {
  readonly key: Buffer
  readonly discoveryKey: Buffer
  readonly encryptionKey: Buffer
  /** This device's writer key, known before the device is added (and the base is writable). */
  readonly localWriterKey: Buffer
  readonly writable: boolean
  /** Appends only what the view lacks: `put-chat` if the title or `updatedAt` would change it, then missing messages. */
  saveLocalChat(chat: Chat): Promise<void>
  deleteChat(chatId: string): Promise<void>
  addDevice(device: Device): Promise<void>
  removeDevice(writerKey: string): Promise<void>
  /** Chats assembled from the view, messages in the view order. */
  chats(): Promise<Chat[]>
  isDeleted(chatId: string): Promise<boolean>
  /** Devices in join order. */
  devices(): Promise<Device[]>
  /** Brings the view up to date with what has replicated so far. */
  update(): Promise<void>
  replicate(isInitiatorOrStream: boolean | ReplicationStream): ReplicationStream
  on(event: 'update' | 'unwritable', listener: () => void): void
  close(): Promise<void>
}

const autobases = new WeakMap<ChatBase, Autobase<Hyperbee>>()

/** Tests only: the Autobase behind a chat base, to append raw values and read confirmation. */
export function autobaseForTest(base: ChatBase): Autobase<Hyperbee> {
  const autobase = autobases.get(base)
  if (!autobase) throw new Error('Not a chat base')
  return autobase
}

/** The writer key this store's device will have in any base, before it has the base key. */
export async function getLocalWriterKey(store: Corestore): Promise<Buffer> {
  const core = Autobase.getLocalCore(store)
  await core.ready()
  const key = core.key
  await core.close()
  return key
}

export async function openChatBase(store: Corestore, opts: OpenChatBaseOptions): Promise<ChatBase> {
  const autobase = new Autobase<Hyperbee>(store, opts.key, {
    valueEncoding: 'json',
    open: (viewStore) =>
      new Hyperbee(viewStore.get('view'), {
        keyEncoding: 'utf-8',
        valueEncoding: 'json',
        extension: false
      }),
    apply: applyOps,
    ...(opts.key === null ? { encrypt: true } : { encryptionKey: opts.encryptionKey }),
    ...(opts.ackInterval === undefined ? {} : { ackInterval: opts.ackInterval })
  })
  await autobase.ready()

  const view = (): Hyperbee => autobase.view
  const localWriter = autobase.local.key.toString('hex')
  const append = async (ops: unknown[]): Promise<void> => {
    if (ops.length > 0) await autobase.append(ops.map(toSyncOp))
  }

  // The creator adds itself (once: Autobase reopens the same base when this store already has one).
  if (opts.key === null && !(await view().get(`devices/${localWriter}`))) {
    await append([{ type: 'add-device', writerKey: localWriter, ...opts.device }])
  }

  const base: ChatBase = {
    key: autobase.key,
    discoveryKey: autobase.discoveryKey,
    encryptionKey: autobase.encryptionKey,
    localWriterKey: autobase.local.key,
    get writable() {
      return autobase.writable
    },

    async saveLocalChat(chat) {
      if (await isDeleted(view(), chat.id)) return
      const ops: SyncOp[] = []
      const current = await readChatRecord(view(), chat.id)
      const { id, title, createdAt, updatedAt } = chat
      const changed = current?.title !== title || current.updatedAt !== updatedAt
      const mine = { title, createdAt, updatedAt, writer: localWriter }
      if (!current || (changed && titleWins(mine, current))) {
        ops.push({ type: 'put-chat', id, title, createdAt, updatedAt })
      }
      const known = new Set((await readMessages(view(), chat.id)).map((m) => m.id))
      for (const message of chat.messages) {
        if (!known.has(message.id)) ops.push({ type: 'add-message', chatId: chat.id, message })
      }
      await append(ops)
    },

    async deleteChat(chatId) {
      if (await isDeleted(view(), chatId)) return
      await append([{ type: 'delete-chat', chatId, at: Date.now() }])
    },

    async addDevice(device) {
      await append([{ type: 'add-device', ...device }])
    },

    async removeDevice(writerKey) {
      await append([{ type: 'remove-device', writerKey }])
    },

    async chats() {
      const chats: Chat[] = []
      for (const id of await readChatIds(view())) {
        const record = await readChatRecord(view(), id)
        if (!record) continue
        const { title, createdAt, updatedAt } = record
        const messages = await readMessages(view(), id)
        chats.push({ schemaVersion: 1, id, title, createdAt, updatedAt, messages })
      }
      return chats
    },

    isDeleted: (chatId) => isDeleted(view(), chatId),
    devices: () => readDevices(view()),
    update: () => autobase.update(),
    replicate: (isInitiatorOrStream) => autobase.replicate(isInitiatorOrStream),
    on(event, listener) {
      autobase.on(event, listener)
    },
    close: () => autobase.close()
  }
  autobases.set(base, autobase)
  return base
}

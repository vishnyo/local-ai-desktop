/**
 * Operations in the chat base and how `apply` turns them into the view (a Hyperbee).
 *
 * Every device runs `applyOps` over the same linearized operations, so it must be deterministic and
 * touch only the view: it reads nothing else, and an operation it can't parse is skipped the same way
 * everywhere. Keys are lowercase hex in operations and in the view.
 *
 * View keys (JSON values):
 *   devices/<writerKey>   DeviceRecord     removed/<writerKey>   true (removal is final)
 *   chats/<chatId>        ChatRecord       deleted/<chatId>      { at } (deletion is final)
 *   messages/<chatId>/<createdAt, 15 digits>/<0 user | 1 assistant>/<messageId>   Message
 *   meta/next-joined      the join number the next device gets
 */
import type { ApplyHost, ApplyNode } from 'autobase'
import type Hyperbee from 'hyperbee'
import type { HyperbeeRange } from 'hyperbee'
import { z } from 'zod'
import { Chat as ChatSchema, CHAT_ID_PATTERN, type Message } from '../shared/chat'

/** The largest message time that fits the 15 digits of a message key. */
const MAX_TIME = 999_999_999_999_999

const HexKey = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/)
  .transform((key) => key.toLowerCase())
const ChatId = z.string().regex(CHAT_ID_PATTERN)
const Time = z.number().nonnegative().max(MAX_TIME)
const MessageSchema = ChatSchema.shape.messages.element
const OpMessage = MessageSchema.extend({ createdAt: Time })

const SyncOpSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('add-device'),
    writerKey: HexKey,
    name: z.string(),
    swarmKey: HexKey
  }),
  z.object({ type: z.literal('remove-device'), writerKey: HexKey }),
  z.object({
    type: z.literal('put-chat'),
    id: ChatId,
    title: ChatSchema.shape.title,
    createdAt: Time,
    updatedAt: Time
  }),
  z.object({ type: z.literal('add-message'), chatId: ChatId, message: OpMessage }),
  z.object({ type: z.literal('delete-chat'), chatId: ChatId, at: Time })
])

export type SyncOp = z.infer<typeof SyncOpSchema>
export type Device = { writerKey: string; name: string; swarmKey: string }

/** Parses an operation, lowercasing its keys. Throws on an invalid one. */
export function toSyncOp(raw: unknown): SyncOp {
  return SyncOpSchema.parse(raw)
}

const DeviceRecord = z.object({ name: z.string(), swarmKey: HexKey, joined: z.number() })
const ChatRecord = z.object({
  title: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  /** The writer of the `put-chat` that set this record, for breaking ties. */
  writer: z.string()
})
type ChatRecord = z.infer<typeof ChatRecord>

const NEXT_JOINED = 'meta/next-joined'
const deviceKey = (writerKey: string): string => `devices/${writerKey}`
const removedKey = (writerKey: string): string => `removed/${writerKey}`
const chatKey = (chatId: string): string => `chats/${chatId}`
const deletedKey = (chatId: string): string => `deleted/${chatId}`

function messageKey(chatId: string, message: Message): string {
  const time = String(Math.floor(message.createdAt)).padStart(15, '0')
  const role = message.role === 'user' ? 0 : 1
  return `messages/${chatId}/${time}/${role}/${message.id}`
}

/** Every key that starts with `prefix`, which ends with `/`. */
function under(prefix: string): HyperbeeRange {
  return { gt: prefix, lt: `${prefix.slice(0, -1)}0` }
}

export async function readDevices(view: Hyperbee): Promise<Device[]> {
  const devices: (Device & { joined: number })[] = []
  for await (const entry of view.createReadStream(under('devices/'))) {
    const record = DeviceRecord.safeParse(entry.value)
    if (!record.success) continue
    const { name, swarmKey, joined } = record.data
    devices.push({ writerKey: entry.key.slice('devices/'.length), name, swarmKey, joined })
  }
  devices.sort((a, b) => a.joined - b.joined)
  return devices.map(({ writerKey, name, swarmKey }) => ({ writerKey, name, swarmKey }))
}

export async function readChatRecord(view: Hyperbee, chatId: string): Promise<ChatRecord | null> {
  const entry = await view.get(chatKey(chatId))
  const record = ChatRecord.safeParse(entry?.value)
  return record.success ? record.data : null
}

export async function readChatIds(view: Hyperbee): Promise<string[]> {
  const ids: string[] = []
  for await (const entry of view.createReadStream(under('chats/'))) {
    ids.push(entry.key.slice('chats/'.length))
  }
  return ids
}

/** The chat's messages in view order: by time, then user before assistant, then id. */
export async function readMessages(view: Hyperbee, chatId: string): Promise<Message[]> {
  const messages: Message[] = []
  for await (const entry of view.createReadStream(under(`messages/${chatId}/`))) {
    const message = MessageSchema.safeParse(entry.value)
    if (message.success) messages.push(message.data)
  }
  return messages
}

export async function isDeleted(view: Hyperbee, chatId: string): Promise<boolean> {
  return (await view.get(deletedKey(chatId))) !== null
}

/** Last writer wins by `updatedAt`; a tie goes to the higher writer key (or the later op of one writer). */
export function titleWins(next: ChatRecord, current: ChatRecord): boolean {
  if (next.updatedAt !== current.updatedAt) return next.updatedAt > current.updatedAt
  return next.writer >= current.writer
}

/** Autobase's `apply`. */
export async function applyOps(nodes: ApplyNode[], view: Hyperbee, host: ApplyHost): Promise<void> {
  for (const node of nodes) {
    const parsed = SyncOpSchema.safeParse(node.value)
    if (!parsed.success) continue
    const op = parsed.data
    const writer = node.from.key.toString('hex')
    if (!(await view.get(deviceKey(writer))) && !(await isBootstrap(op, writer, view, host)))
      continue
    await applyOp(op, writer, view, host)
  }
}

/** The very first operation of a base: the device that created it adds itself. */
async function isBootstrap(
  op: SyncOp,
  writer: string,
  view: Hyperbee,
  host: ApplyHost
): Promise<boolean> {
  return (
    op.type === 'add-device' &&
    op.writerKey === writer &&
    writer === host.key.toString('hex') &&
    (await view.get(NEXT_JOINED)) === null
  )
}

async function applyOp(op: SyncOp, writer: string, view: Hyperbee, host: ApplyHost): Promise<void> {
  switch (op.type) {
    case 'add-device': {
      if (await view.get(deviceKey(op.writerKey))) return
      if (await view.get(removedKey(op.writerKey))) return
      const next = z.number().safeParse((await view.get(NEXT_JOINED))?.value)
      const joined = next.success ? next.data : 0
      await view.put(NEXT_JOINED, joined + 1)
      await view.put(deviceKey(op.writerKey), { name: op.name, swarmKey: op.swarmKey, joined })
      await setIndexers(view, host)
      return
    }
    case 'remove-device': {
      if (!(await view.get(deviceKey(op.writerKey)))) return
      // Removing the last device would leave the base with no indexer, so it is ignored.
      if ((await readDevices(view)).length <= 1) return
      await view.del(deviceKey(op.writerKey))
      await view.put(removedKey(op.writerKey), true)
      const key = Buffer.from(op.writerKey, 'hex')
      // Autobase can't remove its last indexer. That device stays a writer inside Autobase, but it is
      // off the device list, so its operations are ignored from here on. It is demoted, so that if it
      // is still online it hands indexing to the devices that remain (if it is lost, confirmation stops).
      if (host.removeable(key)) await host.removeWriter(key)
      else await host.addWriter(key, { indexer: false })
      await setIndexers(view, host)
      return
    }
    case 'put-chat': {
      if (await isDeleted(view, op.id)) return
      const next = { title: op.title, createdAt: op.createdAt, updatedAt: op.updatedAt, writer }
      const current = await readChatRecord(view, op.id)
      if (current && !titleWins(next, current)) return
      await view.put(chatKey(op.id), next)
      return
    }
    case 'add-message': {
      if (await isDeleted(view, op.chatId)) return
      const key = messageKey(op.chatId, op.message)
      if (await view.get(key)) return
      await view.put(key, op.message)
      return
    }
    case 'delete-chat': {
      if (await isDeleted(view, op.chatId)) return
      await view.put(deletedKey(op.chatId), { at: op.at })
      await view.del(chatKey(op.chatId))
      const keys: string[] = []
      for await (const entry of view.createReadStream(under(`messages/${op.chatId}/`))) {
        keys.push(entry.key)
      }
      for (const key of keys) await view.del(key)
      return
    }
  }
}

/**
 * Indexers kept odd (spike result): the first k devices by join order are indexers, where k is the
 * largest odd number up to the number of devices. Calling `addWriter` again promotes or demotes.
 */
async function setIndexers(view: Hyperbee, host: ApplyHost): Promise<void> {
  const devices = await readDevices(view)
  const k = devices.length % 2 === 1 ? devices.length : devices.length - 1
  for (const [i, device] of devices.entries()) {
    await host.addWriter(Buffer.from(device.writerKey, 'hex'), { indexer: i < k })
  }
}

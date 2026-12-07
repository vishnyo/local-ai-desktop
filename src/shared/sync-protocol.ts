/**
 * Messages between main and the sync utility process (over `parentPort`).
 * Like the other protocols, every message is parsed: the other side is a separate program.
 * Keys travel as hex strings (32 bytes = 64 hex characters).
 */
import { z } from 'zod'
import { Chat as ChatSchema, CHAT_ID_PATTERN } from './chat'

const HexKey = z.string().regex(/^[0-9a-fA-F]{64}$/)
const ChatId = z.string().regex(CHAT_ID_PATTERN)
const nonEmpty = z.string().min(1)

const DeviceInfo = z.object({
  writerKey: HexKey,
  name: z.string(),
  thisDevice: z.boolean(),
  online: z.boolean()
})

const SyncStatus = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({ state: z.literal('starting') }),
  z.object({ state: z.literal('joining') }),
  z.object({ state: z.literal('on'), devices: z.array(DeviceInfo) }),
  /** This device was removed by another one. */
  z.object({ state: z.literal('removed') }),
  z.object({ state: z.literal('error'), message: z.string() })
])

const SyncRequest = z.discriminatedUnion('type', [
  /** `encryptionKey: null` creates a new base. */
  z.object({
    type: z.literal('start'),
    dataDir: nonEmpty,
    deviceName: nonEmpty,
    encryptionKey: HexKey.nullable()
  }),
  z.object({
    type: z.literal('join'),
    dataDir: nonEmpty,
    deviceName: nonEmpty,
    code: z.string().trim().min(1)
  }),
  z.object({ type: z.literal('create-invite') }),
  z.object({ type: z.literal('remove-device'), writerKey: HexKey }),
  z.object({ type: z.literal('local-chat'), chat: ChatSchema }),
  z.object({ type: z.literal('local-delete'), chatId: ChatId }),
  z.object({ type: z.literal('leave') })
])

const SyncEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), status: SyncStatus }),
  /** After create or join; main stores it. */
  z.object({ type: z.literal('base-key'), encryptionKey: HexKey }),
  z.object({
    type: z.literal('invite'),
    code: z.string().trim().min(1),
    expiresAt: z.number().nonnegative()
  }),
  z.object({ type: z.literal('chat'), chat: ChatSchema }),
  z.object({ type: z.literal('chat-deleted'), chatId: ChatId }),
  z.object({ type: z.literal('left') }),
  z.object({ type: z.literal('error'), message: z.string() })
])

export type DeviceInfo = z.infer<typeof DeviceInfo>
export type SyncStatus = z.infer<typeof SyncStatus>
export type SyncRequest = z.infer<typeof SyncRequest>
export type SyncEvent = z.infer<typeof SyncEvent>

export function parseSyncRequest(raw: unknown): SyncRequest | null {
  const result = SyncRequest.safeParse(raw)
  return result.success ? result.data : null
}

export function parseSyncEvent(raw: unknown): SyncEvent | null {
  const result = SyncEvent.safeParse(raw)
  return result.success ? result.data : null
}

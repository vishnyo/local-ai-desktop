/**
 * Saved chats. One JSON file per chat, written by main and read back on start.
 * The renderer imports only the types from here; main and the preload parse with the schemas,
 * because a chat crosses a process boundary (and a file on disk may be damaged or from another version).
 */
import { z } from 'zod'

/** Chat ids become file names, so only a safe set of characters is allowed (UUIDs fit). */
export const CHAT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

const ChatId = z.string().regex(CHAT_ID_PATTERN)

const Message = z.object({
  id: z.string().min(1).max(64),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  createdAt: z.number().nonnegative(),
  status: z.enum(['complete', 'stopped', 'error']),
  /** Why the answer failed, when `status` is `error`. */
  error: z.string().optional()
})

export const Chat = z.object({
  schemaVersion: z.literal(1),
  id: ChatId,
  title: z.string().max(200),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
  messages: z.array(Message)
})

export type Message = z.infer<typeof Message>
export type MessageStatus = Message['status']
export type Chat = z.infer<typeof Chat>

export function parseChat(raw: unknown): Chat | null {
  const result = Chat.safeParse(raw)
  return result.success ? result.data : null
}

export function isChatId(raw: unknown): raw is string {
  return ChatId.safeParse(raw).success
}

/**
 * Messages between the renderer, main and the LLM utility process.
 * Every message that crosses a process boundary is parsed with one of the `parse*` functions:
 * the other side is a separate program, so its messages are treated as untrusted input.
 */
import { z } from 'zod'

const id = z.string().min(1)

const ChatTurn = z.object({ role: z.enum(['user', 'assistant']), text: z.string() })

const GenerateParams = z.object({
  temperature: z.number().min(0).max(2),
  maxTokens: z.int().positive()
})

const LlmRequest = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('generate'),
    id,
    chatId: id,
    turns: z
      .array(ChatTurn)
      .refine((turns) => turns.at(-1)?.role === 'user', 'The last turn must be from the user'),
    params: GenerateParams
  }),
  z.object({ type: z.literal('abort'), id })
])

const LlmEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chunk'), id, text: z.string() }),
  z.object({
    type: z.literal('done'),
    id,
    reason: z.enum(['finished', 'stopped']),
    text: z.string(),
    stats: z.object({ tokens: z.int().nonnegative(), ms: z.number().nonnegative() })
  }),
  z.object({
    type: z.literal('error'),
    id,
    code: z.enum(['busy', 'not-loaded', 'invalid-request', 'generation-failed']),
    message: z.string()
  })
])

/** main → LLM process over `parentPort`. `connect` carries a fresh MessagePort for the renderer. */
const ControlRequest = z.discriminatedUnion('type', [
  z.object({ type: z.literal('load'), modelPath: z.string().min(1) }),
  z.object({ type: z.literal('connect') })
])

/** LLM process → main over `parentPort`. */
const ControlEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('loaded'), modelPath: z.string().min(1) }),
  z.object({ type: z.literal('load-failed'), message: z.string() })
])

/** main → renderer: where the model is in its lifecycle. */
const ModelStatus = z.object({
  state: z.enum(['none', 'loading', 'ready', 'crashed', 'error']),
  modelPath: z.string().optional(),
  message: z.string().optional()
})

export type ChatTurn = z.infer<typeof ChatTurn>
export type GenerateParams = z.infer<typeof GenerateParams>
export type LlmRequest = z.infer<typeof LlmRequest>
export type GenerateRequest = Extract<LlmRequest, { type: 'generate' }>
export type LlmEvent = z.infer<typeof LlmEvent>
export type ControlRequest = z.infer<typeof ControlRequest>
export type ControlEvent = z.infer<typeof ControlEvent>
export type ModelStatus = z.infer<typeof ModelStatus>

function parser<T>(schema: z.ZodType<T>): (raw: unknown) => T | null {
  return (raw) => {
    const result = schema.safeParse(raw)
    return result.success ? result.data : null
  }
}

export const parseLlmRequest = parser(LlmRequest)
export const parseLlmEvent = parser(LlmEvent)
export const parseControlRequest = parser(ControlRequest)
export const parseControlEvent = parser(ControlEvent)
export const parseModelStatus = parser(ModelStatus)

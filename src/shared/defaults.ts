import type { GenerateParams } from './protocol'

/** Kept apart from protocol.ts so the renderer can use it without bundling zod. */
export const DEFAULT_PARAMS: GenerateParams = { temperature: 0.7, maxTokens: 1024 }

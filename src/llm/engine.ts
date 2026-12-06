import type { ChatTurn, GenerateParams } from '../shared/protocol'

/**
 * What the LLM process needs from a model runtime. The host only talks to this interface,
 * so it can be tested with `FakeEngine` and later run on node-llama-cpp without changes.
 */
export interface LlmEngine {
  load(modelPath: string): Promise<void>
  /**
   * Streams the answer through `onChunk`. When `signal` aborts, resolves with the text so far
   * instead of rejecting: a stopped answer is a normal result, not an error.
   */
  generate(
    turns: ChatTurn[],
    params: GenerateParams,
    onChunk: (text: string) => void,
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number }>
}

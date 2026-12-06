import {
  getLlama,
  LlamaChatSession,
  type ChatHistoryItem,
  type Llama,
  type LlamaModel
} from 'node-llama-cpp'
import type { ChatTurn, GenerateParams } from '../shared/protocol'
import type { LlmEngine } from './engine'

/** Upper bound for the context window, so a model trained on 128K tokens does not reserve memory for all of them. */
const MAX_CONTEXT_TOKENS = 8192

/** Our turns in node-llama-cpp's chat history format. */
export function toChatHistory(turns: ChatTurn[]): ChatHistoryItem[] {
  return turns.map((turn) =>
    turn.role === 'user'
      ? { type: 'user', text: turn.text }
      : { type: 'model', response: [turn.text] }
  )
}

interface Loaded {
  model: LlamaModel
  session: LlamaChatSession
  /** The session's initial history (the model's default system prompt), kept for every request. */
  baseHistory: ChatHistoryItem[]
}

/** Runs a GGUF model with node-llama-cpp (llama.cpp). One model and one chat session at a time. */
export class NodeLlamaEngine implements LlmEngine {
  private llama: Promise<Llama> | null = null
  private loaded: Loaded | null = null

  async load(modelPath: string): Promise<void> {
    this.llama ??= getLlama()
    const llama = await this.llama
    const previous = this.loaded
    this.loaded = null
    await previous?.model.dispose()

    const model = await llama.loadModel({ modelPath })
    try {
      const context = await model.createContext({ contextSize: { max: MAX_CONTEXT_TOKENS } })
      const session = new LlamaChatSession({ contextSequence: context.getSequence() })
      this.loaded = { model, session, baseHistory: session.getChatHistory() }
    } catch (error) {
      await model.dispose()
      throw error
    }
  }

  async generate(
    turns: ChatTurn[],
    params: GenerateParams,
    onChunk: (text: string) => void,
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number }> {
    if (!this.loaded) throw new Error('No model loaded')
    const { model, session, baseHistory } = this.loaded
    const last = turns.at(-1)
    if (last?.role !== 'user') throw new Error('The last turn must be from the user')

    // The renderer owns the conversation, so each request replaces the session history with it.
    session.setChatHistory([...baseHistory, ...toChatHistory(turns.slice(0, -1))])
    let partial = ''
    let text: string
    try {
      text = await session.prompt(last.text, {
        signal,
        stopOnAbortSignal: true,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        onTextChunk: (chunk) => {
          partial += chunk
          onChunk(chunk)
        }
      })
    } catch (error) {
      // stopOnAbortSignal covers an abort during generation, but an abort before the first token
      // (while the prompt is still being read) rejects. For the user both are just "stopped".
      if (!signal.aborted) throw error
      text = partial
    }
    return { text, tokens: text === '' ? 0 : model.tokenize(text).length }
  }
}

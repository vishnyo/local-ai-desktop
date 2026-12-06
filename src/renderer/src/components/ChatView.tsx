import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_PARAMS } from '../../../shared/defaults'
import type { LlmEvent, ModelStatus } from '../../../shared/protocol'
import { createChunkBatcher } from '../llm/chunk-batcher'
import { Composer } from './Composer'
import styles from './ChatView.module.css'

interface Message {
  id: string
  role: 'user' | 'assistant'
  text: string
  status: 'done' | 'streaming' | 'stopped' | 'error'
  error?: string
}

/** One conversation kept in component state. Saved chats and the Redux store come in a later milestone. */
export function ChatView({ status }: { status: ModelStatus }): React.JSX.Element {
  const [messages, setMessages] = useState<Message[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const patch = (id: string, change: (m: Message) => Partial<Message>): void =>
    setMessages((all) => patchMessage(all, id, change))

  const batcher = useMemo(
    () =>
      createChunkBatcher((id, text) =>
        setMessages((all) => patchMessage(all, id, (m) => ({ text: m.text + text })))
      ),
    []
  )

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages])

  function onEvent(event: LlmEvent): void {
    if (event.type === 'chunk') {
      batcher.push(event.id, event.text)
      return
    }
    batcher.flushNow()
    if (event.type === 'done')
      patch(event.id, () => ({
        text: event.text,
        status: event.reason === 'finished' ? 'done' : 'stopped'
      }))
    else patch(event.id, () => ({ status: 'error', error: event.message }))
    setActiveId(null)
  }

  function send(text: string): void {
    const id = crypto.randomUUID()
    const history = messages
      .filter((m) => m.status !== 'error' && m.text !== '')
      .map((m) => ({ role: m.role, text: m.text }))
    setMessages((all) => [
      ...all,
      { id: crypto.randomUUID(), role: 'user', text, status: 'done' },
      { id, role: 'assistant', text: '', status: 'streaming' }
    ])
    setActiveId(id)
    window.api.llm.generate(
      {
        id,
        chatId: 'scratch',
        turns: [...history, { role: 'user', text }],
        params: DEFAULT_PARAMS
      },
      onEvent
    )
  }

  return (
    <section className={styles.chat}>
      <div className={styles.list} ref={listRef}>
        {messages.length === 0 && <EmptyState status={status} />}
        {messages.map((m) => (
          <article key={m.id} className={`${styles.message} ${styles[m.role]}`}>
            <div className={styles.text}>
              {m.text}
              {m.status === 'streaming' && <span className={styles.cursor} aria-hidden />}
            </div>
            {m.status === 'stopped' && <div className={styles.note}>Stopped</div>}
            {m.status === 'error' && <div className={styles.error}>Error: {m.error}</div>}
          </article>
        ))}
      </div>
      <Composer
        canSend={status.state === 'ready'}
        generating={activeId !== null}
        onSend={send}
        onStop={() => {
          if (activeId) window.api.llm.abort(activeId)
        }}
      />
    </section>
  )
}

function patchMessage(
  all: Message[],
  id: string,
  change: (m: Message) => Partial<Message>
): Message[] {
  return all.map((m) => (m.id === id ? { ...m, ...change(m) } : m))
}

function EmptyState({ status }: { status: ModelStatus }): React.JSX.Element {
  return (
    <div className={styles.empty}>
      <h1 className={styles.title}>Local AI Desktop</h1>
      <p>A private chat with a language model that runs on this computer.</p>
      {status.state !== 'ready' && (
        <p className={styles.hint}>
          No model is ready yet. Until the model picker is built, start the app with{' '}
          <code>LLM_MODEL_PATH=/path/to/model.gguf npm run dev</code>, or with{' '}
          <code>LLM_ENGINE=fake</code> to try it without a model.
        </p>
      )}
    </div>
  )
}

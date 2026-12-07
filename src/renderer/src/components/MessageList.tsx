import { memo, useEffect, useRef } from 'react'
import type { ChatMessage } from '../store/chatsSlice'
import styles from './ChatView.module.css'

/**
 * Finished messages keep the same object between store updates, so `memo` skips them;
 * only the message that is streaming renders again on each flushed chunk.
 */
const MessageItem = memo(function MessageItem({
  message
}: {
  message: ChatMessage
}): React.JSX.Element {
  const { role, text, status, error } = message
  return (
    <article className={`${styles.message} ${styles[role]}`}>
      <div className={styles.text}>
        {status === 'stopped' && text === '' ? (
          <span className={styles.note}>(stopped)</span>
        ) : (
          text
        )}
        {status === 'streaming' && <span className={styles.cursor} aria-hidden />}
      </div>
      {status === 'stopped' && text !== '' && <div className={styles.note}>Stopped</div>}
      {status === 'error' && <div className={styles.error}>Error: {error}</div>}
    </article>
  )
})

export function MessageList({
  messages,
  empty
}: {
  messages: ChatMessage[]
  empty: React.ReactNode
}): React.JSX.Element {
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages])

  return (
    <div className={styles.list} ref={listRef}>
      {messages.length === 0 && empty}
      {messages.map((m) => (
        <MessageItem key={m.id} message={m} />
      ))}
    </div>
  )
}

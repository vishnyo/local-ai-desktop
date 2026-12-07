import { useState, type FormEvent, type KeyboardEvent } from 'react'
import styles from './Composer.module.css'

interface Props {
  /** Why sending is not possible right now (shown under the input), or null. */
  blockedReason: string | null
  /** An answer in this chat is streaming: show Stop instead of Send. */
  generating: boolean
  /** Stop was pressed and the model has not confirmed yet. */
  stopping: boolean
  onSend: (text: string) => void
  onStop: () => void
}

export function Composer({
  blockedReason,
  generating,
  stopping,
  onSend,
  onStop
}: Props): React.JSX.Element {
  const [text, setText] = useState('')
  const trimmed = text.trim()
  const canSend = blockedReason === null && !generating

  function submit(event?: FormEvent): void {
    event?.preventDefault()
    if (!canSend || trimmed === '') return
    onSend(trimmed)
    setText('')
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
  }

  return (
    <form className={styles.composer} onSubmit={submit}>
      <div className={styles.field}>
        <textarea
          className={styles.input}
          aria-label="Message"
          aria-describedby={blockedReason ? 'composer-blocked' : undefined}
          placeholder="Write a message. Enter sends, Shift+Enter adds a line."
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {blockedReason && !generating && (
          <p id="composer-blocked" className={styles.reason}>
            {blockedReason}
          </p>
        )}
      </div>
      {generating ? (
        <button type="button" className={styles.stop} onClick={onStop} disabled={stopping}>
          {stopping ? 'Stopping…' : 'Stop'}
        </button>
      ) : (
        <button type="submit" className={styles.send} disabled={!canSend || trimmed === ''}>
          Send
        </button>
      )}
    </form>
  )
}

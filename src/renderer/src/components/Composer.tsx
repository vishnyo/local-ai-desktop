import { useState, type FormEvent, type KeyboardEvent } from 'react'
import styles from './Composer.module.css'

interface Props {
  canSend: boolean
  generating: boolean
  onSend: (text: string) => void
  onStop: () => void
}

export function Composer({ canSend, generating, onSend, onStop }: Props): React.JSX.Element {
  const [text, setText] = useState('')
  const trimmed = text.trim()

  function submit(event?: FormEvent): void {
    event?.preventDefault()
    if (!canSend || generating || trimmed === '') return
    onSend(trimmed)
    setText('')
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
  }

  return (
    <form className={styles.composer} onSubmit={submit}>
      <textarea
        className={styles.input}
        aria-label="Message"
        placeholder="Write a message. Enter sends, Shift+Enter adds a line."
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {generating ? (
        <button type="button" className={styles.stop} onClick={onStop}>
          Stop
        </button>
      ) : (
        <button type="submit" className={styles.send} disabled={!canSend || trimmed === ''}>
          Send
        </button>
      )}
    </form>
  )
}

import type { ModelStatus } from '../../../shared/protocol'
import { selectActiveChat } from '../store/chatsSlice'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { sendMessage, stopGeneration } from '../store/thunks'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import styles from './ChatView.module.css'

const NO_MESSAGES: never[] = []

/** Why the user cannot send right now, or null when they can. */
function sendBlockedReason(model: ModelStatus, answeringElsewhere: boolean): string | null {
  if (model.state === 'loading') return 'The model is loading…'
  if (model.state === 'crashed') return 'The model process stopped. Restart it in the status bar.'
  if (model.state !== 'ready') return 'No model is ready yet.'
  if (answeringElsewhere) return 'Another chat is still answering.'
  return null
}

export function ChatView(): React.JSX.Element {
  const dispatch = useAppDispatch()
  const chat = useAppSelector(selectActiveChat)
  const model = useAppSelector((s) => s.model.status)
  const generation = useAppSelector((s) => s.generation)

  const answeringHere = generation.status !== 'idle' && generation.chatId === chat?.id
  const answeringElsewhere = generation.status !== 'idle' && !answeringHere
  const blocked = sendBlockedReason(model, answeringElsewhere)

  return (
    <section className={styles.chat}>
      <MessageList messages={chat?.messages ?? NO_MESSAGES} empty={<EmptyState model={model} />} />
      <Composer
        blockedReason={blocked}
        generating={answeringHere}
        stopping={answeringHere && generation.status === 'stopping'}
        onSend={(text) => dispatch(sendMessage(text))}
        onStop={() => dispatch(stopGeneration())}
      />
    </section>
  )
}

function EmptyState({ model }: { model: ModelStatus }): React.JSX.Element {
  return (
    <div className={styles.empty}>
      <h1 className={styles.title}>Local AI Desktop</h1>
      <p>A private chat with a language model that runs on this computer.</p>
      {model.state !== 'ready' && (
        <p className={styles.hint}>
          No model is ready yet. Until the model picker is built, start the app with{' '}
          <code>LLM_MODEL_PATH=/path/to/model.gguf npm run dev</code>, or with{' '}
          <code>LLM_ENGINE=fake</code> to try it without a model.
        </p>
      )}
    </div>
  )
}

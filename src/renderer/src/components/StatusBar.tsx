import { fileName } from '../format'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { setupOpened } from '../store/modelSlice'
import styles from './StatusBar.module.css'

const STATUS_TEXT = {
  none: 'No model',
  loading: 'Loading model…',
  ready: 'Model ready',
  crashed: 'Model process crashed',
  error: 'Model failed to load'
} as const

export function StatusBar(): React.JSX.Element {
  const dispatch = useAppDispatch()
  const status = useAppSelector((s) => s.model.status)
  const stats = useAppSelector((s) => s.generation.lastStats)
  // Loading a model replaces the one in the LLM process: not while one loads or an answer streams.
  const busy = useAppSelector(
    (s) => s.model.status.state === 'loading' || s.generation.status !== 'idle'
  )
  const { versions } = window.api
  const tokensPerSecond = stats && stats.ms > 0 ? (stats.tokens / stats.ms) * 1000 : null

  return (
    <footer className={styles.bar}>
      <span role="status" className={styles.status}>
        {STATUS_TEXT[status.state]}
        {status.modelPath && ` · ${fileName(status.modelPath)}`}
        {status.message && ` · ${status.message}`}
        {status.state === 'crashed' && (
          <button
            type="button"
            className={styles.restart}
            onClick={() => window.api.model.restart()}
          >
            Restart
          </button>
        )}
        <button
          type="button"
          className={styles.restart}
          disabled={busy}
          title={busy ? 'Wait until the model has loaded and the answer has finished' : undefined}
          onClick={() => dispatch(setupOpened())}
        >
          {status.modelPath ? 'Change model' : 'Choose model'}
        </button>
      </span>
      {tokensPerSecond !== null && (
        <span title="Speed of the last answer">
          {tokensPerSecond.toFixed(1)} tokens/s · {stats?.tokens} tokens
        </span>
      )}
      <span>
        Electron {versions.electron} · Chromium {versions.chrome} · Node {versions.node}
      </span>
    </footer>
  )
}

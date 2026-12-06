import styles from './App.module.css'
import { ChatView } from './components/ChatView'
import { useModelStatus } from './useModelStatus'

const STATUS_TEXT = {
  none: 'No model',
  loading: 'Loading model…',
  ready: 'Model ready',
  crashed: 'Model process crashed',
  error: 'Model failed to load'
} as const

/** Last part of a path, for both / and \\ separators. */
function fileName(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path
}

export function App(): React.JSX.Element {
  const { versions } = window.api
  const status = useModelStatus()
  return (
    <div className={styles.shell}>
      <ChatView status={status} />
      <footer className={styles.footer}>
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
        </span>
        <span>
          Electron {versions.electron} · Chromium {versions.chrome} · Node {versions.node}
        </span>
      </footer>
    </div>
  )
}

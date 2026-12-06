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

export function App(): React.JSX.Element {
  const { versions } = window.api
  const status = useModelStatus()
  return (
    <div className={styles.shell}>
      <ChatView status={status} />
      <footer className={styles.footer}>
        <span role="status">
          {STATUS_TEXT[status.state]}
          {status.modelPath && ` · ${status.modelPath}`}
          {status.message && ` · ${status.message}`}
        </span>
        <span>
          Electron {versions.electron} · Chromium {versions.chrome} · Node {versions.node}
        </span>
      </footer>
    </div>
  )
}

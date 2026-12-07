import styles from './App.module.css'
import { ChatView } from './components/ChatView'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'

export function App(): React.JSX.Element {
  return (
    <div className={styles.shell}>
      <Sidebar />
      <ChatView />
      <StatusBar />
    </div>
  )
}

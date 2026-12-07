import styles from './App.module.css'
import { ChatView } from './components/ChatView'
import { ModelSetup } from './components/ModelSetup'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { useAppSelector } from './store/hooks'
import { selectShowSetup } from './store/modelSlice'

export function App(): React.JSX.Element {
  const showSetup = useAppSelector(selectShowSetup)
  return (
    <div className={styles.shell}>
      <Sidebar />
      {showSetup ? <ModelSetup /> : <ChatView />}
      <StatusBar />
    </div>
  )
}

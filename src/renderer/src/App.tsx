import styles from './App.module.css'

export function App(): React.JSX.Element {
  const { versions } = window.api
  return (
    <div className={styles.shell}>
      <main className={styles.main}>
        <h1 className={styles.title}>Local AI Desktop</h1>
        <p className={styles.lead}>
          A private chat with a language model that runs on this computer.
        </p>
      </main>
      <footer className={styles.footer}>
        Electron {versions.electron} · Chromium {versions.chrome} · Node {versions.node}
      </footer>
    </div>
  )
}

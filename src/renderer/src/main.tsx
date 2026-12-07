import './styles/global.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { App } from './App'
import { connectStore, createAppStore } from './store/store'

const root = document.getElementById('root')
if (!root) throw new Error('#root element is missing')

const store = createAppStore({
  api: window.api,
  newId: () => crypto.randomUUID(),
  now: () => Date.now()
})
connectStore(store, window.api)

createRoot(root).render(
  <StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </StrictMode>
)

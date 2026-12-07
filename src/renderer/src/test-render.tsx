import { render } from '@testing-library/react'
import { Provider } from 'react-redux'
import type { Chat } from '../../shared/chat'
import type { ModelStatus } from '../../shared/protocol'
import { App } from './App'
import { connectStore, createAppStore } from './store/store'
import { installFakeApi } from './test-api'

/** Renders the whole app with a real store on top of the fake `window.api`. */
export function renderApp(
  status: ModelStatus = { state: 'ready', modelPath: 'fake' },
  savedChats: Chat[] = []
) {
  const fake = installFakeApi(status, savedChats)
  let n = 0
  const store = createAppStore({ api: fake.api, newId: () => `id${++n}`, now: () => Date.now() })
  connectStore(store, fake.api)
  const view = render(
    <Provider store={store}>
      <App />
    </Provider>
  )
  return { ...fake, store, view }
}

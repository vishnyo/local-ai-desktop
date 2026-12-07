import { render } from '@testing-library/react'
import { Provider } from 'react-redux'
import type { Chat } from '../../shared/chat'
import type { CatalogInfo, ModelStatus } from '../../shared/protocol'
import { App } from './App'
import { connectStore, createAppStore } from './store/store'
import { installFakeApi, ROOMY } from './test-api'

/** Renders the whole app with a real store on top of the fake `window.api`. */
export function renderApp(
  status: ModelStatus = { state: 'ready', modelPath: 'fake' },
  savedChats: Chat[] = [],
  catalog: CatalogInfo = ROOMY
) {
  const fake = installFakeApi(status, savedChats, catalog)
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

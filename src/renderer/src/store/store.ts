import {
  combineReducers,
  configureStore,
  createListenerMiddleware,
  type ThunkAction,
  type UnknownAction
} from '@reduxjs/toolkit'
import type { DesktopApi } from '../../../shared/api'
import { chatsReducer } from './chatsSlice'
import { generationReducer } from './generationSlice'
import { addListeners } from './listeners'
import { downloadProgressed, modelReducer, modelStatusChanged } from './modelSlice'
import { loadChats } from './thunks'

/** Everything the store's side effects need from outside, so tests can pass fakes. */
export interface StoreExtra {
  api: DesktopApi
  newId: () => string
  now: () => number
  /** How the chunk batcher waits for the next frame; defaults to `requestAnimationFrame`. */
  schedule?: (callback: () => void) => void
}

const rootReducer = combineReducers({
  chats: chatsReducer,
  generation: generationReducer,
  model: modelReducer
})

export type RootState = ReturnType<typeof rootReducer>
export type AppStore = ReturnType<typeof createAppStore>
export type AppDispatch = AppStore['dispatch']
export type AppThunk<R = void> = ThunkAction<R, RootState, StoreExtra, UnknownAction>

export function createAppStore(extra: StoreExtra) {
  const listener = createListenerMiddleware({ extra })
  const store = configureStore({
    reducer: rootReducer,
    middleware: (getDefault) =>
      getDefault({ thunk: { extraArgument: extra } }).prepend(listener.middleware)
  })
  addListeners(listener.startListening.withTypes<RootState, AppDispatch, StoreExtra>())
  return store
}

/** Loads saved chats and follows the model status and downloads. Returns a function that stops following. */
export function connectStore(store: AppStore, api: DesktopApi): () => void {
  void store.dispatch(loadChats())
  const stopStatus = api.model.onStatus((status) => store.dispatch(modelStatusChanged(status)))
  const stopProgress = api.model.onDownloadProgress((p) => store.dispatch(downloadProgressed(p)))
  return () => {
    stopStatus()
    stopProgress()
  }
}

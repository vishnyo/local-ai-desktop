import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { DownloadProgress, DownloadResult, ModelStatus } from '../../../shared/protocol'

interface ModelState {
  /** What main reports about the LLM process. */
  status: ModelStatus
  /** The download in progress, if any. Kept apart from `status`: an old model may still be loaded. */
  download: DownloadProgress | null
  /** Why the last download did not finish. */
  downloadError: Omit<Extract<DownloadResult, { ok: false }>, 'ok'> | null
  /** 'auto': the setup screen shows only while there is no usable model. */
  setup: 'auto' | 'open' | 'closed'
}

const initialState: ModelState = {
  status: { state: 'none' },
  download: null,
  downloadError: null,
  setup: 'auto'
}

const modelSlice = createSlice({
  name: 'model',
  initialState,
  reducers: {
    modelStatusChanged(state, action: PayloadAction<ModelStatus>) {
      state.status = action.payload
      // A model was chosen and is loading: the chat comes back; a load error reopens setup ('auto').
      if (action.payload.state === 'loading') state.setup = 'auto'
    },
    setupOpened(state) {
      state.setup = 'open'
    },
    setupClosed(state) {
      state.setup = 'closed'
    },
    downloadStarted(state, action: PayloadAction<string>) {
      if (state.download) return
      state.download = { id: action.payload, done: 0, total: 0 }
      state.downloadError = null
    },
    downloadProgressed(state, action: PayloadAction<DownloadProgress>) {
      if (state.download?.id !== action.payload.id) return
      state.download = action.payload
    },
    downloadEnded(state, action: PayloadAction<DownloadResult>) {
      state.download = null
      const result = action.payload
      state.downloadError = result.ok ? null : { reason: result.reason, message: result.message }
    }
  }
})

export const {
  modelStatusChanged,
  setupOpened,
  setupClosed,
  downloadStarted,
  downloadProgressed,
  downloadEnded
} = modelSlice.actions
export const modelReducer = modelSlice.reducer

/** Whether the model setup screen replaces the chat. */
export function selectShowSetup(state: { model: ModelState }): boolean {
  const { setup, download, status } = state.model
  if (download || setup === 'open') return true
  return setup === 'auto' && (status.state === 'none' || status.state === 'error')
}

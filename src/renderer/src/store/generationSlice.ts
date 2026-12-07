import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

export interface GenerationStats {
  tokens: number
  ms: number
}

/**
 * The one answer the model can work on at a time: idle → generating → (stopping →) idle.
 * Actions that do not fit the current state are ignored, so a late or repeated event cannot
 * knock the state machine into a wrong state.
 */
export interface GenerationState {
  status: 'idle' | 'generating' | 'stopping'
  requestId?: string
  chatId?: string
  messageId?: string
  /** Numbers from the last finished answer, for the tokens/s readout. */
  lastStats?: GenerationStats
}

const initialState: GenerationState = { status: 'idle' }

const generationSlice = createSlice({
  name: 'generation',
  initialState,
  reducers: {
    started(
      state,
      action: PayloadAction<{ requestId: string; chatId: string; messageId: string }>
    ) {
      if (state.status !== 'idle') return
      Object.assign(state, { status: 'generating', ...action.payload })
    },
    stopRequested(state) {
      if (state.status === 'generating') state.status = 'stopping'
    },
    ended(state, action: PayloadAction<{ requestId: string; stats?: GenerationStats }>) {
      if (state.status === 'idle' || state.requestId !== action.payload.requestId) return
      return { status: 'idle', lastStats: action.payload.stats ?? state.lastStats }
    }
  }
})

export const { started, stopRequested, ended } = generationSlice.actions
export const generationReducer = generationSlice.reducer

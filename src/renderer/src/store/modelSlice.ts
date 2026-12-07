import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { ModelStatus } from '../../../shared/protocol'

/** Mirrors the model status that main reports. Download progress joins it with the model picker. */
const modelSlice = createSlice({
  name: 'model',
  initialState: { status: { state: 'none' } as ModelStatus },
  reducers: {
    modelStatusChanged(state, action: PayloadAction<ModelStatus>) {
      state.status = action.payload
    }
  }
})

export const { modelStatusChanged } = modelSlice.actions
export const modelReducer = modelSlice.reducer

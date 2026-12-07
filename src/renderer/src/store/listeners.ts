import type { TypedStartListening, UnknownAction } from '@reduxjs/toolkit'
import {
  assistantFinished,
  chatCreated,
  chatRemoved,
  toSavedChat,
  type ChatEntry
} from './chatsSlice'
import { ended } from './generationSlice'
import { modelStatusChanged } from './modelSlice'
import type { AppDispatch, RootState, StoreExtra } from './store'

type StartListening = TypedStartListening<RootState, AppDispatch, StoreExtra>

const chatIn = (state: RootState, id: string): ChatEntry | undefined => state.chats.entities[id]

/** The chat an action asks to save, if it is one of the actions that do. */
function chatToSave(action: UnknownAction): string | null {
  if (chatCreated.match(action)) return action.payload.id
  if (assistantFinished.match(action)) return action.payload.chatId
  return null
}

export function addListeners(startListening: StartListening): void {
  // Disk writes run one after another, so an older version of a chat can never land after a newer one.
  let writes: Promise<unknown> = Promise.resolve()
  const enqueue = (write: () => Promise<void>, what: string): Promise<void> => {
    const next = writes.then(write).catch((error: unknown) => console.error(what, error))
    writes = next
    return next
  }

  // Save a chat when it is created and when an answer ends — never per chunk.
  // A repeated `assistantFinished` changes nothing in the reducer, so it is not saved twice.
  startListening({
    predicate: (action, current, previous) => {
      const id = chatToSave(action)
      return id !== null && chatIn(current, id) !== chatIn(previous, id)
    },
    effect: async (action, { getState, extra }) => {
      const id = chatToSave(action)
      const chat = id === null ? undefined : chatIn(getState(), id)
      if (!chat) return
      const saved = toSavedChat(chat)
      await enqueue(() => extra.api.chats.save(saved), `Could not save chat ${saved.id}`)
    }
  })

  startListening({
    actionCreator: chatRemoved,
    effect: async (action, { extra }) => {
      const id = action.payload
      await enqueue(() => extra.api.chats.remove(id), `Could not delete chat ${id}`)
    }
  })

  // If the model process dies mid-answer, end that answer as an error so the chat is usable again.
  startListening({
    actionCreator: modelStatusChanged,
    effect: (action, { getState, dispatch, extra }) => {
      if (action.payload.state !== 'crashed') return
      const { status, requestId, chatId, messageId } = getState().generation
      if (status === 'idle' || !requestId || !chatId || !messageId) return
      dispatch(
        assistantFinished({
          chatId,
          messageId,
          status: 'error',
          error: action.payload.message ?? 'The model process stopped',
          at: extra.now()
        })
      )
      dispatch(ended({ requestId }))
    }
  })
}

import { createEntityAdapter, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { Chat, Message, MessageStatus } from '../../../shared/chat'

/** In memory a message can also be `streaming`; it is never saved in that state. */
export type ChatMessage = Omit<Message, 'status'> & { status: MessageStatus | 'streaming' }
export type ChatEntry = Omit<Chat, 'messages'> & { messages: ChatMessage[] }

export const NEW_CHAT_TITLE = 'New chat'
const TITLE_LENGTH = 40

const adapter = createEntityAdapter<ChatEntry>({
  sortComparer: (a, b) => b.updatedAt - a.updatedAt
})

const initialState = adapter.getInitialState({
  activeId: null as string | null,
  loaded: false
})

function streamingMessage(chat: ChatEntry | undefined, messageId: string) {
  const message = chat?.messages.find((m) => m.id === messageId)
  return message?.status === 'streaming' ? message : undefined
}

const chatsSlice = createSlice({
  name: 'chats',
  initialState,
  reducers: {
    /** Adds the chats read from disk. A chat started before loading finished is kept as it is. */
    chatsLoaded(state, action: PayloadAction<Chat[]>) {
      adapter.addMany(state, action.payload)
      state.loaded = true
      if (state.activeId === null || !state.entities[state.activeId])
        state.activeId = state.ids[0] ?? null
    },
    chatCreated(state, action: PayloadAction<{ id: string; createdAt: number }>) {
      const { id, createdAt } = action.payload
      adapter.addOne(state, {
        schemaVersion: 1,
        id,
        title: NEW_CHAT_TITLE,
        createdAt,
        updatedAt: createdAt,
        messages: []
      })
      state.activeId = id
    },
    chatSelected(state, action: PayloadAction<string>) {
      if (state.entities[action.payload]) state.activeId = action.payload
    },
    chatRemoved(state, action: PayloadAction<string>) {
      adapter.removeOne(state, action.payload)
      if (state.activeId === action.payload) state.activeId = state.ids[0] ?? null
    },
    /** The user's message plus an empty assistant message that the answer streams into. */
    userMessageAdded(
      state,
      action: PayloadAction<{
        chatId: string
        userMessageId: string
        assistantMessageId: string
        text: string
        at: number
      }>
    ) {
      const { chatId, userMessageId, assistantMessageId, text, at } = action.payload
      const chat = state.entities[chatId]
      if (!chat) return
      if (!chat.messages.some((m) => m.role === 'user'))
        chat.title = text.replace(/\s+/g, ' ').trim().slice(0, TITLE_LENGTH)
      chat.messages.push(
        { id: userMessageId, role: 'user', text, createdAt: at, status: 'complete' },
        { id: assistantMessageId, role: 'assistant', text: '', createdAt: at, status: 'streaming' }
      )
      chat.updatedAt = at
    },
    assistantChunkAppended(
      state,
      action: PayloadAction<{ chatId: string; messageId: string; text: string }>
    ) {
      const { chatId, messageId, text } = action.payload
      const message = streamingMessage(state.entities[chatId], messageId)
      if (message) message.text += text
    },
    /** Ends a streaming message. A second call for the same message changes nothing. */
    assistantFinished(
      state,
      action: PayloadAction<{
        chatId: string
        messageId: string
        status: MessageStatus
        text?: string
        error?: string
        at: number
      }>
    ) {
      const { chatId, messageId, status, text, error, at } = action.payload
      const chat = state.entities[chatId]
      const message = streamingMessage(chat, messageId)
      if (!chat || !message) return
      message.status = status
      if (text !== undefined) message.text = text
      if (error !== undefined) message.error = error
      chat.updatedAt = at
    }
  }
})

export const {
  chatsLoaded,
  chatCreated,
  chatSelected,
  chatRemoved,
  userMessageAdded,
  assistantChunkAppended,
  assistantFinished
} = chatsSlice.actions
export const chatsReducer = chatsSlice.reducer

type WithChats = { chats: typeof initialState }
export const { selectAll: selectChats, selectById: selectChatById } = adapter.getSelectors(
  (state: WithChats) => state.chats
)
export const selectActiveChat = (state: WithChats): ChatEntry | undefined =>
  state.chats.activeId === null ? undefined : state.chats.entities[state.chats.activeId]

/** The chat as it is written to disk: an answer still streaming is left out. */
export function toSavedChat(chat: ChatEntry): Chat {
  return {
    ...chat,
    messages: chat.messages.filter((m): m is Message => m.status !== 'streaming')
  }
}

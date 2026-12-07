import { DEFAULT_PARAMS } from '../../../shared/defaults'
import type { ChatTurn, DownloadResult, LlmEvent } from '../../../shared/protocol'
import { createChunkBatcher } from '../llm/chunk-batcher'
import {
  assistantChunkAppended,
  assistantFinished,
  chatCreated,
  chatRemoved,
  chatsLoaded,
  selectChatById,
  userMessageAdded,
  type ChatEntry,
  type ChatMessage
} from './chatsSlice'
import { ended, started, stopRequested } from './generationSlice'
import { downloadEnded, downloadStarted } from './modelSlice'
import type { AppThunk } from './store'

export const loadChats =
  (): AppThunk<Promise<void>> =>
  async (dispatch, _getState, { api }) => {
    try {
      dispatch(chatsLoaded(await api.chats.list()))
    } catch (error) {
      console.error('Could not load saved chats', error)
      dispatch(chatsLoaded([]))
    }
  }

export const newChat =
  (): AppThunk =>
  (dispatch, _getState, { newId, now }) => {
    dispatch(chatCreated({ id: newId(), createdAt: now() }))
  }

export const deleteChat =
  (id: string): AppThunk =>
  (dispatch, getState) => {
    // The answer in progress must finish (or be stopped) before its chat can go.
    if (getState().generation.chatId === id) return
    dispatch(chatRemoved(id))
  }

/** Turns the model sees as history: answers that failed or came back empty are left out. */
function historyOf(messages: ChatMessage[]): ChatTurn[] {
  return messages
    .filter((m) => (m.status === 'complete' || m.status === 'stopped') && m.text !== '')
    .map(({ role, text }) => ({ role, text }))
}

/**
 * Sends `text` in the active chat (a new chat if there is none) and streams the answer into it.
 * Events are tied to the chat that asked, so switching chats mid-answer does not move the text.
 */
export const sendMessage =
  (text: string): AppThunk =>
  (dispatch, getState, { api, newId, now, schedule }) => {
    const trimmed = text.trim()
    const state = getState()
    if (trimmed === '' || state.generation.status !== 'idle') return
    if (state.model.status.state !== 'ready') return

    let chatId = state.chats.activeId
    if (chatId === null) {
      chatId = newId()
      dispatch(chatCreated({ id: chatId, createdAt: now() }))
    }
    const chat = selectChatById(getState(), chatId) as ChatEntry | undefined
    if (!chat) return
    const turns = [...historyOf(chat.messages), { role: 'user' as const, text: trimmed }]

    const messageId = newId()
    const requestId = messageId
    dispatch(
      userMessageAdded({
        chatId,
        userMessageId: newId(),
        assistantMessageId: messageId,
        text: trimmed,
        at: now()
      })
    )
    dispatch(started({ requestId, chatId, messageId }))

    const target = { chatId, messageId }
    const batcher = createChunkBatcher(
      (_id, chunk) => dispatch(assistantChunkAppended({ ...target, text: chunk })),
      schedule
    )

    function onEvent(event: LlmEvent): void {
      if (event.type === 'chunk') {
        batcher.push(event.id, event.text)
        return
      }
      batcher.flushNow()
      if (event.type === 'done') {
        const status = event.reason === 'finished' ? 'complete' : 'stopped'
        dispatch(assistantFinished({ ...target, status, text: event.text, at: now() }))
        dispatch(ended({ requestId, stats: event.stats }))
      } else {
        dispatch(assistantFinished({ ...target, status: 'error', error: event.message, at: now() }))
        dispatch(ended({ requestId }))
      }
    }

    api.llm.generate({ id: requestId, chatId, turns, params: DEFAULT_PARAMS }, onEvent)
  }

export const stopGeneration =
  (): AppThunk =>
  (dispatch, getState, { api }) => {
    const { status, requestId } = getState().generation
    if (status !== 'generating' || requestId === undefined) return
    dispatch(stopRequested())
    api.llm.abort(requestId)
  }

/** Downloads (or reuses) a catalog model. Main loads it when done; the status then moves to `loading`. */
export const downloadModel =
  (id: string): AppThunk<Promise<void>> =>
  async (dispatch, getState, { api }) => {
    if (getState().model.download) return
    dispatch(downloadStarted(id))
    let result: DownloadResult
    try {
      result = await api.model.download(id)
    } catch (error) {
      result = { ok: false, reason: 'failed', message: String(error) }
    }
    dispatch(downloadEnded(result))
  }

export const cancelDownload =
  (): AppThunk =>
  (_dispatch, getState, { api }) => {
    if (getState().model.download) api.model.cancelDownload()
  }

/** Opens the file dialog; main loads the picked file. */
export const pickModelFile =
  (): AppThunk<Promise<void>> =>
  async (_dispatch, _getState, { api }) => {
    try {
      await api.model.pickFile()
    } catch (error) {
      console.error('Could not open the model file', error)
    }
  }

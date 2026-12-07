import { chatSelected, selectChats } from '../store/chatsSlice'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { deleteChat, newChat } from '../store/thunks'
import styles from './Sidebar.module.css'

export function Sidebar(): React.JSX.Element {
  const dispatch = useAppDispatch()
  const chats = useAppSelector(selectChats)
  const activeId = useAppSelector((s) => s.chats.activeId)
  const answeringId = useAppSelector((s) => s.generation.chatId)

  return (
    <nav className={styles.sidebar} aria-label="Chats">
      <button type="button" className={styles.new} onClick={() => dispatch(newChat())}>
        New chat
      </button>
      <ul className={styles.list}>
        {chats.map((chat) => (
          <li key={chat.id} className={chat.id === activeId ? styles.active : undefined}>
            <button
              type="button"
              className={styles.open}
              aria-current={chat.id === activeId ? 'page' : undefined}
              onClick={() => dispatch(chatSelected(chat.id))}
            >
              {chat.title}
            </button>
            <button
              type="button"
              className={styles.delete}
              aria-label={`Delete chat ${chat.title}`}
              title={chat.id === answeringId ? 'Wait for the answer or stop it first' : 'Delete'}
              disabled={chat.id === answeringId}
              onClick={() => dispatch(deleteChat(chat.id))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

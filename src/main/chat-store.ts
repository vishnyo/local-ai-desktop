import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isChatId, parseChat, type Chat } from '../shared/chat'

export interface ChatStore {
  /** Every readable chat, newest first. A damaged or unknown file is skipped, not fatal. */
  list(): Promise<Chat[]>
  save(chat: Chat): Promise<void>
  remove(id: string): Promise<void>
}

/**
 * One JSON file per chat in `dir`. A save writes a temp file and renames it over the old one,
 * so a crash in the middle of a write leaves the previous version, never half a file.
 */
export function createChatStore(
  dir: string,
  onSkip: (file: string, reason: string) => void = (file, reason) =>
    console.error(`Skipped chat file ${file}: ${reason}`)
): ChatStore {
  const fileOf = (id: string): string => {
    if (!isChatId(id)) throw new Error(`Invalid chat id: ${JSON.stringify(id)}`)
    return join(dir, `${id}.json`)
  }

  async function readChat(name: string): Promise<Chat | null> {
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(join(dir, name), 'utf8'))
    } catch (error) {
      onSkip(name, error instanceof Error ? error.message : String(error))
      return null
    }
    const chat = parseChat(raw)
    if (!chat) onSkip(name, 'not a chat this version can read')
    else if (`${chat.id}.json` !== name) {
      onSkip(name, 'file name does not match the chat id')
      return null
    }
    return chat
  }

  return {
    async list() {
      let names: string[]
      try {
        names = await readdir(dir)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw error
      }
      const chats = await Promise.all(names.filter((n) => n.endsWith('.json')).map(readChat))
      return chats
        .filter((chat): chat is Chat => chat !== null)
        .sort((a, b) => b.updatedAt - a.updatedAt)
    },

    async save(chat) {
      const file = fileOf(chat.id)
      await mkdir(dir, { recursive: true })
      const temp = `${file}.${randomUUID()}.tmp`
      try {
        await writeFile(temp, JSON.stringify(chat), 'utf8')
        await rename(temp, file)
      } catch (error) {
        await rm(temp, { force: true })
        throw error
      }
    },

    async remove(id) {
      await rm(fileOf(id), { force: true })
    }
  }
}

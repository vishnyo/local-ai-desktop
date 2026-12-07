import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { writeFileAtomic } from './atomic-write'

const SettingsFile = z.object({
  schemaVersion: z.literal(1),
  /** The model to load on start: one the user downloaded or picked. */
  modelPath: z.string().min(1).optional()
})

export type Settings = Omit<z.infer<typeof SettingsFile>, 'schemaVersion'>

export interface SettingsStore {
  /** The saved settings, or `{}` when there are none or the file cannot be read. */
  load(): Promise<Settings>
  save(settings: Settings): Promise<void>
}

/** App settings in one JSON file (`userData/settings.json`). */
export function createSettingsStore(
  file: string,
  onError: (reason: string) => void = (reason) =>
    console.error(`Ignored settings file ${file}: ${reason}`)
): SettingsStore {
  return {
    async load() {
      let raw: unknown
      try {
        raw = JSON.parse(await readFile(file, 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
        onError(error instanceof Error ? error.message : String(error))
        return {}
      }
      const parsed = SettingsFile.safeParse(raw)
      if (!parsed.success) {
        onError('not a settings file this version can read')
        return {}
      }
      const { modelPath } = parsed.data
      return modelPath === undefined ? {} : { modelPath }
    },

    async save(settings) {
      await writeFileAtomic(file, JSON.stringify({ schemaVersion: 1, ...settings }))
    }
  }
}

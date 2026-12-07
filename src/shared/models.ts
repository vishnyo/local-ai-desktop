/**
 * The built-in list of models the user can download, and the check of whether one fits this computer.
 * No zod here: the renderer imports this file. Data crossing a process boundary is parsed in protocol.ts.
 */

export interface CatalogModel {
  /** Also the file name in the models folder (`<id>.gguf`), so only `a-z`, `0-9`, `.` and `-`, starting with a letter or digit. */
  id: string
  name: string
  /** node-llama-cpp model URI of one `.gguf` file: `hf:<user>/<repo>/<file>`. */
  uri: string
  sizeBytes: number
  /** Below this much RAM the model may not load, or answers very slowly. */
  minRamGb: number
  note: string
  recommended?: true
}

export interface SystemInfo {
  totalRamBytes: number
  freeDiskBytes: number
}

export type FitWarning = 'low-ram' | 'low-disk'

const GIB = 1024 ** 3
/** Space to leave free after a download, so the disk is not filled to the last byte. */
const DISK_HEADROOM_BYTES = GIB

/**
 * Small instruct models with permissive licenses, 4-bit quantized (Q4_K_M).
 * Sizes are the exact file sizes on Hugging Face (checked 2026-12-07).
 */
export const CATALOG: readonly CatalogModel[] = [
  {
    id: 'qwen2.5-1.5b-instruct',
    name: 'Qwen2.5 1.5B Instruct',
    uri: 'hf:Qwen/Qwen2.5-1.5B-Instruct-GGUF/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sizeBytes: 1_117_320_736,
    minRamGb: 4,
    note: 'Good answers for its size, many languages. Apache 2.0.',
    recommended: true
  },
  {
    id: 'smollm2-1.7b-instruct',
    name: 'SmolLM2 1.7B Instruct',
    uri: 'hf:bartowski/SmolLM2-1.7B-Instruct-GGUF/SmolLM2-1.7B-Instruct-Q4_K_M.gguf',
    sizeBytes: 1_055_609_824,
    minRamGb: 4,
    note: 'Small and fast, best in English. Apache 2.0.'
  },
  {
    id: 'phi-3.5-mini-instruct',
    name: 'Phi-3.5 mini Instruct',
    uri: 'hf:bartowski/Phi-3.5-mini-instruct-GGUF/Phi-3.5-mini-instruct-Q4_K_M.gguf',
    sizeBytes: 2_393_232_672,
    minRamGb: 8,
    note: 'Stronger reasoning, about twice as slow. MIT.'
  }
]

export function findCatalogModel(id: unknown): CatalogModel | undefined {
  return CATALOG.find((m) => m.id === id)
}

/**
 * `ok` is false only when the file cannot fit on the disk. Low RAM is a warning, not a stop:
 * the model may still load, just slowly.
 */
export function checkFit(
  model: CatalogModel,
  system: SystemInfo
): { ok: boolean; warnings: FitWarning[] } {
  const warnings: FitWarning[] = []
  if (system.totalRamBytes < model.minRamGb * GIB) warnings.push('low-ram')
  if (system.freeDiskBytes < model.sizeBytes + DISK_HEADROOM_BYTES) warnings.push('low-disk')
  return { ok: system.freeDiskBytes >= model.sizeBytes, warnings }
}

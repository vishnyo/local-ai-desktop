export interface ChunkBatcher {
  push(id: string, text: string): void
  /** Flushes everything pending right away, e.g. before applying the final `done` text. */
  flushNow(): void
}

/**
 * A model can send dozens of small chunks between two screen frames. Updating React state for each
 * one wastes renders, so chunks are joined per request id and flushed at most once per frame.
 */
export function createChunkBatcher(
  flush: (id: string, text: string) => void,
  schedule: (callback: () => void) => void = (cb) => requestAnimationFrame(cb)
): ChunkBatcher {
  const pending = new Map<string, string>()
  let scheduled = false

  function flushNow(): void {
    scheduled = false
    const entries = [...pending]
    pending.clear()
    for (const [id, text] of entries) flush(id, text)
  }

  return {
    push(id, text) {
      pending.set(id, (pending.get(id) ?? '') + text)
      if (scheduled) return
      scheduled = true
      schedule(() => {
        if (scheduled) flushNow()
      })
    },
    flushNow
  }
}

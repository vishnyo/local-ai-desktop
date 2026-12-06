/**
 * The only surface the renderer gets from the preload script (`window.api`).
 * Keep it narrow: named, typed operations — never a generic `invoke(channel)` or raw `ipcRenderer`.
 */
export interface DesktopApi {
  readonly versions: Readonly<{ electron: string; chrome: string; node: string }>
}

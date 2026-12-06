import { expectTypeOf } from 'vitest'
import type { DesktopApi } from './api'

// The bridge must not leak Electron's IPC primitives to the renderer.
expectTypeOf<DesktopApi>().not.toHaveProperty('ipcRenderer')
expectTypeOf<DesktopApi>().not.toHaveProperty('invoke')
expectTypeOf<DesktopApi>().not.toHaveProperty('send')

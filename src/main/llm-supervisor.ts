import { parseControlEvent, type ControlRequest, type ModelStatus } from '../shared/protocol'

/** The part of Electron's `UtilityProcess` the supervisor uses, so tests can pass a fake. */
export interface ChildLike {
  postMessage(message: unknown, transfer?: unknown[]): void
  on(event: 'message', listener: (message: unknown) => void): this
  on(event: 'exit', listener: (code: number) => void): this
  kill(): boolean
}

export interface LlmSupervisorDeps<Port> {
  fork: () => ChildLike
  createChannel: () => { port1: Port; port2: Port }
  sendPortToRenderer: (port: Port) => void
  onStatus: (status: ModelStatus) => void
}

export interface LlmSupervisor {
  start(): void
  /** Creates a fresh channel: one end to the LLM process, the other to the window (call on every page load). */
  connectRenderer(): void
  load(modelPath: string): void
  restart(): void
  stop(): void
  getStatus(): ModelStatus
}

/** Owns the LLM utility process: starts it, hands out ports, loads the model, notices crashes. */
export function createLlmSupervisor<Port>(deps: LlmSupervisorDeps<Port>): LlmSupervisor {
  let child: ChildLike | null = null
  let lastModelPath: string | undefined
  let status: ModelStatus = { state: 'none' }

  function setStatus(next: ModelStatus): void {
    status = next
    deps.onStatus(next)
  }

  function send(child: ChildLike, message: ControlRequest, transfer?: Port[]): void {
    child.postMessage(message, transfer)
  }

  function spawn(): ChildLike {
    const spawned = deps.fork()
    child = spawned
    spawned.on('message', (raw) => {
      if (spawned !== child) return
      const event = parseControlEvent(raw)
      if (!event) return
      // A model replaced by a newer load while it was loading is not the one the user wants.
      if (event.type === 'loaded') {
        if (event.modelPath === lastModelPath)
          setStatus({ state: 'ready', modelPath: event.modelPath })
      } else setStatus({ state: 'error', modelPath: lastModelPath, message: event.message })
    })
    spawned.on('exit', (code) => {
      if (spawned !== child) return
      child = null
      if (code === 0) setStatus({ state: 'none' })
      else
        setStatus({
          state: 'crashed',
          modelPath: lastModelPath,
          message: `The model process stopped unexpectedly (exit code ${code})`
        })
    })
    return spawned
  }

  const supervisor: LlmSupervisor = {
    start() {
      if (!child) spawn()
    },

    connectRenderer() {
      if (!child) return
      const { port1, port2 } = deps.createChannel()
      send(child, { type: 'connect' }, [port1])
      deps.sendPortToRenderer(port2)
    },

    load(modelPath) {
      const target = child ?? spawn()
      lastModelPath = modelPath
      setStatus({ state: 'loading', modelPath })
      send(target, { type: 'load', modelPath })
    },

    restart() {
      supervisor.stop()
      spawn()
      supervisor.connectRenderer()
      if (lastModelPath) supervisor.load(lastModelPath)
      else setStatus({ state: 'none' })
    },

    stop() {
      const old = child
      child = null
      old?.kill()
    },

    getStatus: () => status
  }
  return supervisor
}

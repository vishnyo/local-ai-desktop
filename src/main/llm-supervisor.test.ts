import { describe, expect, it } from 'vitest'
import type { ModelStatus } from '../shared/protocol'
import { createLlmSupervisor, type ChildLike } from './llm-supervisor'

class FakeChild implements ChildLike {
  readonly sent: { message: unknown; transfer: unknown[] | undefined }[] = []
  killed = false
  private readonly messageListeners: ((message: unknown) => void)[] = []
  private readonly exitListeners: ((code: number) => void)[] = []

  postMessage(message: unknown, transfer?: unknown[]): void {
    this.sent.push({ message, transfer })
  }
  on(event: 'message', listener: (message: unknown) => void): this
  on(event: 'exit', listener: (code: number) => void): this
  on(
    event: 'message' | 'exit',
    listener: ((message: unknown) => void) | ((code: number) => void)
  ): this {
    if (event === 'message') this.messageListeners.push(listener as (message: unknown) => void)
    else this.exitListeners.push(listener as (code: number) => void)
    return this
  }
  kill(): boolean {
    this.killed = true
    return true
  }
  emitMessage(message: unknown): void {
    for (const l of this.messageListeners) l(message)
  }
  emitExit(code: number): void {
    for (const l of this.exitListeners) l(code)
  }
}

function setup() {
  const children: FakeChild[] = []
  const rendererPorts: unknown[] = []
  const statuses: ModelStatus[] = []
  let channel = 0
  const supervisor = createLlmSupervisor({
    fork: () => {
      const child = new FakeChild()
      children.push(child)
      return child
    },
    createChannel: () => {
      channel++
      return { port1: `llm-end-${channel}`, port2: `renderer-end-${channel}` }
    },
    sendPortToRenderer: (port) => rendererPorts.push(port),
    onStatus: (s) => statuses.push(s)
  })
  const child = (i = 0): FakeChild => {
    const c = children[i]
    if (!c) throw new Error(`no child ${i}`)
    return c
  }
  return { supervisor, children, child, rendererPorts, statuses }
}

describe('createLlmSupervisor', () => {
  it('start forks the LLM process once', () => {
    const { supervisor, children } = setup()
    supervisor.start()
    supervisor.start()
    expect(children).toHaveLength(1)
  })

  it('connectRenderer gives one end of a new channel to the LLM process and the other to the renderer', () => {
    const { supervisor, child, rendererPorts } = setup()
    supervisor.start()
    supervisor.connectRenderer()
    expect(child().sent).toEqual([{ message: { type: 'connect' }, transfer: ['llm-end-1'] }])
    expect(rendererPorts).toEqual(['renderer-end-1'])
  })

  it('load sends {type:"load"} and reports loading, then ready when the process confirms', () => {
    const { supervisor, child, statuses } = setup()
    supervisor.start()
    supervisor.load('/m.gguf')
    expect(child().sent.at(-1)?.message).toEqual({ type: 'load', modelPath: '/m.gguf' })
    expect(statuses.at(-1)).toEqual({ state: 'loading', modelPath: '/m.gguf' })
    child().emitMessage({ type: 'loaded', modelPath: '/m.gguf' })
    expect(statuses.at(-1)).toEqual({ state: 'ready', modelPath: '/m.gguf' })
    expect(supervisor.getStatus()).toEqual({ state: 'ready', modelPath: '/m.gguf' })
  })

  it('ignores "loaded" for a model that a newer load already replaced', () => {
    const { supervisor, child, statuses } = setup()
    supervisor.start()
    supervisor.load('/a.gguf')
    supervisor.load('/b.gguf')
    child().emitMessage({ type: 'loaded', modelPath: '/a.gguf' })
    expect(statuses.at(-1)).toEqual({ state: 'loading', modelPath: '/b.gguf' })
    child().emitMessage({ type: 'loaded', modelPath: '/b.gguf' })
    expect(statuses.at(-1)).toEqual({ state: 'ready', modelPath: '/b.gguf' })
  })

  it('load-failed → status error with the message; invalid messages are ignored', () => {
    const { supervisor, child, statuses } = setup()
    supervisor.start()
    supervisor.load('/m.gguf')
    child().emitMessage({ type: 'nonsense' })
    child().emitMessage({ type: 'load-failed', message: 'bad file' })
    expect(statuses.at(-1)).toEqual({ state: 'error', modelPath: '/m.gguf', message: 'bad file' })
  })

  it('child exit with a non-zero code → status crashed', () => {
    const { supervisor, child, statuses } = setup()
    supervisor.start()
    supervisor.load('/m.gguf')
    child().emitExit(3)
    expect(statuses.at(-1)).toMatchObject({ state: 'crashed', modelPath: '/m.gguf' })
  })

  it('restart forks again, sends a new port and reloads the last model', () => {
    const { supervisor, children, child, rendererPorts, statuses } = setup()
    supervisor.start()
    supervisor.connectRenderer()
    supervisor.load('/m.gguf')
    child().emitExit(1)
    supervisor.restart()
    expect(children).toHaveLength(2)
    expect(child(1).sent.map((s) => s.message)).toEqual([
      { type: 'connect' },
      { type: 'load', modelPath: '/m.gguf' }
    ])
    expect(rendererPorts).toEqual(['renderer-end-1', 'renderer-end-2'])
    expect(statuses.at(-1)).toEqual({ state: 'loading', modelPath: '/m.gguf' })
  })

  it('restart of a running process kills the old one', () => {
    const { supervisor, child } = setup()
    supervisor.start()
    supervisor.restart()
    expect(child(0).killed).toBe(true)
  })

  it('ignores the exit of a process it already replaced or stopped', () => {
    const { supervisor, child, statuses } = setup()
    supervisor.start()
    supervisor.restart()
    child(0).emitExit(1)
    expect(statuses.some((s) => s.state === 'crashed')).toBe(false)
    supervisor.stop()
    child(1).emitExit(1)
    expect(statuses.some((s) => s.state === 'crashed')).toBe(false)
  })

  it('load before start forks the process first', () => {
    const { supervisor, children } = setup()
    supervisor.load('/m.gguf')
    expect(children).toHaveLength(1)
  })
})

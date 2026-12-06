/**
 * Entry of the LLM utility process (forked by main through `llm-supervisor`).
 * Control messages (`connect`, `load`) come from main over `process.parentPort`;
 * generate/abort come straight from the window over the MessagePort that `connect` carries.
 */
import type { MessagePortMain } from 'electron'
import { parseControlRequest, type ControlEvent } from '../shared/protocol'
import type { LlmEngine } from './engine'
import { FakeEngine } from './fake-engine'
import { createLlmHost } from './host'

/** Used until the real engine lands (next milestone), so the app tells the user why nothing loads. */
const noEngine: LlmEngine = {
  load: () =>
    Promise.reject(
      new Error('Real models are not supported yet. Start the app with LLM_ENGINE=fake.')
    ),
  generate: () => Promise.reject(new Error('No model is loaded'))
}

const engine = process.env['LLM_ENGINE'] === 'fake' ? new FakeEngine() : noEngine
let rendererPort: MessagePortMain | null = null
const host = createLlmHost(engine, (event) => rendererPort?.postMessage(event))

function reply(event: ControlEvent): void {
  process.parentPort.postMessage(event)
}

process.parentPort.on('message', ({ data, ports }) => {
  const request = parseControlRequest(data)
  if (!request) return
  if (request.type === 'connect') {
    const [port] = ports
    if (!port) return
    rendererPort?.close()
    rendererPort = port
    port.on('message', (event) => host.handle(event.data))
    port.start()
    return
  }
  host.load(request.modelPath).then(
    () => reply({ type: 'loaded', modelPath: request.modelPath }),
    (error: unknown) =>
      reply({
        type: 'load-failed',
        message: error instanceof Error ? error.message : String(error)
      })
  )
})

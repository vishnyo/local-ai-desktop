/**
 * Minimal types for the Holepunch modules the sync process uses (they ship none).
 * Only the members this code calls; values read from cores and the view are `unknown` and parsed.
 */

declare module 'corestore' {
  /** A replication stream (streamx Duplex). */
  export interface ReplicationStream {
    pipe<T extends ReplicationStream>(destination: T): T
    destroy(error?: Error): void
    on(event: 'error', listener: (error: Error) => void): this
  }

  export interface Hypercore {
    readonly key: Buffer
    readonly length: number
    ready(): Promise<void>
    close(): Promise<void>
  }

  export default class Corestore {
    constructor(storage: string)
    ready(): Promise<void>
    get(opts: { key: Buffer } | { name: string } | string): Hypercore
    close(): Promise<void>
  }
}

declare module 'hyperbee' {
  import type { Hypercore } from 'corestore'

  export interface HyperbeeEntry {
    key: string
    value: unknown
  }

  export interface HyperbeeRange {
    gt?: string
    gte?: string
    lt?: string
    lte?: string
  }

  export default class Hyperbee {
    constructor(
      core: Hypercore,
      opts: { keyEncoding: 'utf-8'; valueEncoding: 'json'; extension: false }
    )
    get(key: string): Promise<HyperbeeEntry | null>
    put(key: string, value: unknown): Promise<void>
    del(key: string): Promise<void>
    createReadStream(range: HyperbeeRange): AsyncIterable<HyperbeeEntry>
  }
}

declare module 'autobase' {
  import type Corestore from 'corestore'
  import type { Hypercore, ReplicationStream } from 'corestore'

  /** One node handed to `apply`: the appended value and the writer core it came from. */
  export interface ApplyNode {
    value: unknown
    from: { key: Buffer }
  }

  /** The host calls `apply` may make. */
  export interface ApplyHost {
    readonly key: Buffer
    addWriter(key: Buffer, opts?: { indexer?: boolean }): Promise<void>
    removeWriter(key: Buffer): Promise<void>
    removeable(key: Buffer): boolean
  }

  export interface ViewStore {
    get(name: string): Hypercore
  }

  export interface AutobaseOptions<View> {
    valueEncoding: 'json'
    open(store: ViewStore): View
    apply(nodes: ApplyNode[], view: View, host: ApplyHost): Promise<void>
    encrypt?: boolean
    encryptionKey?: Buffer
    ackInterval?: number
  }

  export default class Autobase<View> {
    constructor(store: Corestore, key: Buffer | null, opts: AutobaseOptions<View>)
    static getLocalCore(store: Corestore): Hypercore
    readonly key: Buffer
    readonly discoveryKey: Buffer
    readonly encryptionKey: Buffer
    readonly local: Hypercore
    readonly view: View
    readonly writable: boolean
    readonly length: number
    readonly signedLength: number
    ready(): Promise<void>
    update(): Promise<void>
    append(value: unknown): Promise<void>
    replicate(isInitiator: boolean | ReplicationStream): ReplicationStream
    on(event: 'update' | 'unwritable', listener: () => void): this
    close(): Promise<void>
  }
}

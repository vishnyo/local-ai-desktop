# local-ai-desktop v1 — implementation plan

> For agentic workers: implement task by task (superpowers:executing-plans). Steps use `- [ ]` checkboxes.
> Stop after each **milestone** for review before starting the next one.
> After each milestone, before the review stop, write a walkthrough page for the author: see "Walkthrough pages".

## Walkthrough pages

The author learns the code milestone by milestone, so each finished milestone gets a teaching page.

- One self-contained HTML file per milestone: `learn/m<N>-<topic>.html` (existing: `m1-scaffold`, `m2-streaming`,
  `m3-real-model`, `m4-saved-chats`). `learn/` is gitignored; the pages are not part of the product.
- `learn/index.html` is the home page: one card per milestone linking to its page. Every page's menu starts
  with an "All pages" link back to it.
- Must open offline by double-click: inline CSS, no web fonts, CDN or scripts from the network. Dark theme.
  Copy the style and the milestone menu from the latest page, add the new page to the menu on every page, and
  add its card to `index.html`.
- Content: a line map of the data flow, then each stop with the real code (file and line), what it does and
  why; the ideas behind the design with likely interview questions and answers; weak spots, each with its
  effect and a fix; hands-on exercises. Check every code excerpt, test name and claim against the code.
- Backup: copy the pages to `pet-projects/local-ai-desktop-learn/` in the author's private repo
  `vishnyo/resume`, then commit and push there. On a fresh clone, `learn/` is empty: get the earlier pages
  from that folder first.

**Goal:** a desktop chat with a local LLM (Electron + React + TypeScript), tokens streamed from a separate LLM
process with Stop, chats saved locally, tested and built in CI, ready to be made public.

**Architecture:** main owns windows, persistence, model files and the LLM process lifecycle. The LLM runs in an
Electron `utilityProcess` (node-llama-cpp) behind an `LlmEngine` interface. Main hands one end of a
`MessageChannelMain` to the LLM process and the other to the preload, so `generate/abort/chunk/done` go
renderer↔LLM directly. Main talks to the LLM process over `parentPort` only for `load`. The renderer is React +
Redux Toolkit with no Node access.

**Tech stack:** electron 45.6, electron-vite 6.0, electron-builder 26.18, node-llama-cpp 3.22, react 19.3,
@reduxjs/toolkit 2.16 + react-redux 9.3, zod, vitest 5.1 + @testing-library/react 16.3, ESLint (flat config,
typescript-eslint), CSS modules.

**Spec:** `docs/design.md` (approved 2026-12-06, spike result inside).

## Global constraints

- TypeScript `strict: true` everywhere; no `any` in source (lint rule).
- Window: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; renderer gets only `window.api`.
- Preload is CommonJS (sandboxed preloads cannot be ESM). Main and the LLM entry are ESM (`format: 'es'`),
  because node-llama-cpp is ESM-only. node-llama-cpp is external (not bundled) and in `asarUnpack` with
  `@node-llama-cpp/*`.
- Every message crossing a process boundary is parsed with a zod schema from `src/shared/protocol.ts`.
- No automatic model download; download starts only after the user chooses a model.
- Written from scratch: no code copied from other products. README states only what is built.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; author email is the GitHub noreply.
- Check library docs (or the package's `.d.ts`) before using an API not already used in the repo.

## Review focus (inputs the spec implies but is silent on)

1. Stop pressed before the first chunk arrives → `done{reason:'stopped'}` with empty text; message saved as
   `stopped`, UI back to idle. (Task 4, Task 9)
2. LLM process dies mid-generation → in-flight message becomes `error`, generation idle, model `crashed`;
   "Restart" re-forks and reloads the same model. (Task 6, Task 9)
3. User switches chat while an answer streams → chunks keep going to the chat that asked (keyed by request id),
   not to the active chat. (Task 8)
4. A corrupt or unknown-schema chat file on disk → skipped with a logged error, other chats load, app starts. (Task 7)
5. Download cancelled or failing midway, or not enough disk/RAM → partial file removed, state back to `none` with
   the reason; low-RAM/disk warning shown before download. (Task 10)

## File structure

```
src/shared/protocol.ts      zod schemas + types for LLM requests/events and main↔LLM control messages
src/shared/chat.ts          Chat / Message types + zod schema for persisted chats (schemaVersion 1)
src/shared/models.ts        model catalog (2–3 entries, one recommended) + fitness check
src/shared/api.ts           DesktopApi type exposed as window.api
src/llm/engine.ts           LlmEngine interface
src/llm/fake-engine.ts      scripted engine for tests and `LLM_ENGINE=fake`
src/llm/node-llama-engine.ts real engine (node-llama-cpp)
src/llm/host.ts             request handling, one generation at a time, abort; transport-agnostic
src/llm/index.ts            utility-process entry: wires parentPort + renderer port to host
src/main/index.ts           app + window
src/main/llm-supervisor.ts  fork/restart, port hand-off, load, status events
src/main/chat-store.ts      JSON-per-chat persistence with atomic writes
src/main/model-files.ts     catalog download (cancelable), file picker, free disk/RAM
src/main/ipc.ts             ipcMain.handle registrations
src/preload/index.ts        window.api implementation
src/renderer/src/store/*    store.ts, chatsSlice.ts, generationSlice.ts, modelSlice.ts, persistence.ts
src/renderer/src/llm/chunk-batcher.ts   per-frame chunk coalescing
src/renderer/src/components/*  App, Sidebar, ChatView, MessageList, MessageItem, Composer, ModelSetup, StatusBar
```

## Milestone 1 — scaffold + CI (review stop)

### Task 1: Project scaffold, strict TS, lint, Vitest, secure window

**Files:** `package.json`, `electron.vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `vitest.config.ts`,
`src/main/index.ts`, `src/preload/index.ts`, `src/shared/api.ts`, `src/renderer/index.html`,
`src/renderer/src/{main.tsx,App.tsx}`, `.github/workflows/ci.yml`, `LICENSE` (MIT), `.gitignore`, `.nvmrc`.

- [ ] Scaffold with `npm create @quick-start/electron@latest . -- --template react-ts`, then remove template
      demo code/assets; set exact dependency versions from the tech stack.
- [ ] TS version: latest that typescript-eslint supports (check its peer range; TS 7 if supported).
- [ ] `electron.vite.config.ts`: main `format:'es'` with inputs `index` and `llm` (`src/llm/index.ts`);
      preload CJS; renderer with `@vitejs/plugin-react`.
- [ ] BrowserWindow with the Global-constraints webPreferences; CSP meta in `index.html`
      (`default-src 'self'; style-src 'self' 'unsafe-inline'`); block `window.open` and navigation.
- [ ] Scripts: `dev`, `build`, `typecheck` (`tsc --noEmit` per tsconfig), `lint`, `test` (`vitest run`), `package`.
- [ ] Vitest projects: `node` env for `src/{shared,llm,main}`, `jsdom` for `src/renderer`.
- [ ] Test `src/shared/api.test.ts`: a type-level test (`expectTypeOf`) that `DesktopApi` has no `ipcRenderer`/`invoke`
      member — keeps the bridge narrow.
- [ ] CI `ci.yml`: on push/PR: `npm ci`, lint, typecheck, test on ubuntu-latest; on `main` also macos-latest and
      windows-latest (matrix).
- [ ] Verify: `npm run lint && npm run typecheck && npm test` pass; `npm run dev` opens an empty window.
- [ ] Commit `chore: scaffold electron-vite react-ts app with strict TS, lint, vitest, CI`.
- [ ] After review: create the GitHub repository and push; check CI goes green.

## Milestone 2 — LLM process, protocol, streaming with Stop (fake engine) (review stop)

### Task 2: Protocol

**Files:** `src/shared/protocol.ts`, `src/shared/protocol.test.ts`
**Produces:**

```ts
type ChatTurn = { role: 'user' | 'assistant'; text: string }
type GenerateParams = { temperature: number; maxTokens: number }        // defaults 0.7 / 1024
type LlmRequest =
  | { type: 'generate'; id: string; chatId: string; turns: ChatTurn[]; params: GenerateParams }
  | { type: 'abort'; id: string }
type LlmEvent =
  | { type: 'chunk'; id: string; text: string }
  | { type: 'done'; id: string; reason: 'finished' | 'stopped'; text: string; stats: { tokens: number; ms: number } }
  | { type: 'error'; id: string; code: 'busy' | 'not-loaded' | 'invalid-request' | 'generation-failed'; message: string }
type ControlRequest = { type: 'load'; modelPath: string }
type ControlEvent = { type: 'loaded'; modelPath: string } | { type: 'load-failed'; message: string }
parseLlmRequest(x: unknown): LlmRequest | null      // same for parseLlmEvent / parseControlRequest / parseControlEvent
```

- [ ] Tests: valid messages round-trip; unknown `type`, missing `id`, `turns` ending with `assistant`,
      `temperature` outside 0–2, `maxTokens` ≤ 0 → `null`.
- [ ] Implement with zod discriminated unions; run tests; commit `feat(shared): typed LLM protocol with zod validation`.

### Task 3: Engine interface + FakeEngine

**Files:** `src/llm/engine.ts`, `src/llm/fake-engine.ts`, `src/llm/fake-engine.test.ts`
**Produces:**

```ts
interface LlmEngine {
  load(modelPath: string): Promise<void>
  generate(
    turns: ChatTurn[],
    params: GenerateParams,
    onChunk: (text: string) => void,
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number }>
}
class FakeEngine implements LlmEngine {
  constructor(opts?: { tokens?: string[]; delayMs?: number; failAt?: number })
}
```

- [ ] Tests: emits scripted tokens in order; abort mid-stream resolves with the partial text (does not reject);
      `failAt` rejects; `generate` before `load` rejects.
- [ ] Implement; commit `feat(llm): engine interface and fake engine`.

### Task 4: LLM host

**Files:** `src/llm/host.ts`, `src/llm/host.test.ts`
**Produces:** `createLlmHost(engine: LlmEngine, send: (e: LlmEvent) => void): { handle(raw: unknown): void; load(path: string): Promise<void> }`

- [ ] Tests (FakeEngine, `send` spy): generate → chunk events then `done{finished}` with stats; abort → `done{stopped}`
      with partial text; **abort before first chunk → `done{stopped, text:''}`**; second generate while busy →
      `error{busy}` and the first continues; generate before load → `error{not-loaded}`; invalid message →
      `error{invalid-request}` (id `'unknown'` if absent); engine throws → `error{generation-failed}` and host is idle again.
- [ ] Implement (one `AbortController` per active request; ms measured with `performance.now()`); commit.

### Task 5: Wiring — utility process entry, supervisor, preload, minimal UI

**Files:** `src/llm/index.ts`, `src/main/llm-supervisor.ts`, `src/main/llm-supervisor.test.ts`, `src/preload/index.ts`,
`src/shared/api.ts`, `src/renderer/src/llm/chunk-batcher.ts` (+ test), `src/renderer/src/components/{ChatView,Composer}.tsx`
**Produces:**

```ts
// window.api (DesktopApi)
llm.generate(req: Omit<Extract<LlmRequest,{type:'generate'}>,'type'>, onEvent: (e: LlmEvent) => void): void
llm.abort(id: string): void
model.onStatus(cb: (s: ModelStatus) => void): () => void
type ModelStatus = { state: 'none' | 'loading' | 'ready' | 'crashed' | 'error'; modelPath?: string; message?: string }
// main (ModelStatus lives in protocol.ts with a zod schema, because it crosses main → renderer)
createLlmSupervisor<Port>(deps: { fork: () => ChildLike; createChannel: () => { port1: Port; port2: Port };
                                  sendPortToRenderer: (port: Port) => void; onStatus: (s: ModelStatus) => void }):
  { start(): void; connectRenderer(): void; load(path: string): void; restart(): void; stop(): void; getStatus(): ModelStatus }
// connectRenderer() runs on every page load: one end goes to the LLM process as ControlRequest {type:'connect'},
// the other to the window over the 'llm:port' channel.
// renderer
createChunkBatcher(flush: (id: string, text: string) => void, schedule?: (cb: () => void) => void): { push(id: string, text: string): void; flushNow(): void }
```

- [ ] Supervisor tests with a fake `ChildLike`: start forks once; connectRenderer sends one port to each side; `load` sends `{type:'load'}`;
      child `exit` with non-zero code → status `crashed`; `restart` forks again, sends a new port and reloads the last path.
- [ ] Chunk batcher tests: 100 pushes in one frame → one flush with joined text; `flushNow` flushes pending;
      separate ids are not merged.
- [ ] `LLM_ENGINE=fake` env selects FakeEngine in `src/llm/index.ts` (dev without a model).
- [ ] Minimal UI: textarea + Send/Stop, streaming text through the batcher (local component state for now).
- [ ] Verify by hand: `LLM_ENGINE=fake npm run dev` streams; Stop keeps partial text. Commit.

## Milestone 3 — real model (review stop)

### Task 6: NodeLlamaEngine + crash handling

**Files:** `src/llm/node-llama-engine.ts`, `src/llm/node-llama-engine.test.ts`

- [ ] `load`: `getLlama()` once, `loadModel`, `createContext`, one `LlamaChatSession`; reload disposes the old model.
- [ ] `generate`: `session.setChatHistory(...)` from `turns` except the last, then
      `prompt(last.text, {signal, stopOnAbortSignal: true, temperature, maxTokens, onTextChunk})`;
      tokens counted from the response (check API).
- [ ] Test (`describe.skipIf(!process.env.LLM_TEST_MODEL)`): with a tiny GGUF, streams > 0 chunks and abort keeps
      partial. CI smoke job runs it on 3 OS with SmolLM2-135M cached (`actions/cache`), only if it stays < 5 min.
- [ ] UI: model status bar; on `crashed` show "Model process stopped — Restart" calling `api.model.restart()`.
- [ ] Verify by hand with a real model; commit.

## Milestone 4 — chats, persistence, Redux Toolkit (review stop)

### Task 7: Chat persistence in main

**Files:** `src/shared/chat.ts`, `src/main/chat-store.ts`, `src/main/chat-store.test.ts`, `src/main/ipc.ts`
**Produces:**

```ts
type Message = { id: string; role: 'user' | 'assistant'; text: string; createdAt: number; status: 'complete' | 'stopped' | 'error' }
type Chat = { schemaVersion: 1; id: string; title: string; createdAt: number; updatedAt: number; messages: Message[] }
createChatStore(dir: string): { list(): Promise<Chat[]>; save(chat: Chat): Promise<void>; remove(id: string): Promise<void> }
window.api.chats: { list(): Promise<Chat[]>; save(chat: Chat): Promise<void>; remove(id: string): Promise<void> }
```

- [ ] Tests in a temp dir: save then list returns it; save writes via temp file + rename (no `.tmp` left);
      **corrupt JSON and `schemaVersion: 2` files are skipped, others load**; remove deletes; ids with `/` or `..` rejected.
- [ ] Implement; commit.

### Task 8: RTK slices + persistence listener

**Files:** `src/renderer/src/store/{store,chatsSlice,generationSlice,modelSlice,persistence}.ts` + tests
**Produces:** `chatsSlice` (entity adapter; `chatCreated`, `chatRemoved`, `userMessageAdded`, `assistantChunkAppended{chatId,messageId,text}`,
`assistantFinished{chatId,messageId,status}`, `chatsLoaded`), `generationSlice`
(`{status:'idle'|'generating'|'stopping', requestId?, chatId?, messageId?}`; `started`, `stopRequested`, `ended`),
`modelSlice` (mirrors `ModelStatus` + download progress), thunks `sendMessage(chatId, text)` and `stopGeneration()`.

- [ ] Tests: legal transitions; **`stopRequested` while idle and `started` while generating are ignored**;
      **chunks for chat A land in chat A after `activeChatId` switched to B**; persistence listener saves a chat once on
      `assistantFinished` and on `chatCreated`/`chatRemoved`, never on chunks; title = first 40 chars of the first user message.
- [ ] StatusBar shows model state and tokens/s of the last answer (from `done.stats`); light/dark via `prefers-color-scheme`.
- [ ] Move the UI to the store: Sidebar (list/new/delete), MessageList (finished messages `React.memo`, only the
      streaming one re-renders), Composer disabled with a reason while no model is ready or generating.
- [ ] Component test (RTL, mocked `window.api` with FakeEngine-like events): send → text streams → Stop → partial
      stays and message shows "stopped". Commit.

### Task 9: Crash + stop edge cases end to end in the store

- [ ] Tests: model `crashed` during generation → message `error`, generation `idle`; Stop before first chunk →
      message `stopped` with empty text rendered as "(stopped)". Commit.

## Milestone 5 — model choice, packaging, README (review stop)

### Task 10: Model catalog, choice screen, download

**Files:** `src/shared/models.ts` (+ test), `src/main/model-files.ts` (+ test), `src/renderer/src/components/ModelSetup.tsx`
**Produces:**

```ts
type CatalogModel = { id: string; name: string; uri: string; sizeBytes: number; minRamGb: number; note: string; recommended?: true }
checkFit(m: CatalogModel, sys: { totalRamBytes: number; freeDiskBytes: number }): { ok: boolean; warnings: ('low-ram' | 'low-disk')[] }
window.api.model: { catalog(): Promise<{ models: CatalogModel[]; system: SystemInfo }>; download(id: string): void;
                    cancelDownload(): void; pickFile(): Promise<string | null>; restart(): void;
                    onDownloadProgress(cb: (p: { id: string; done: number; total: number }) => void): () => void }
```

- [ ] Pick 2–3 small instruct GGUF models (≤ ~2.5 GB, permissive licenses), check exact sizes on Hugging Face.
- [ ] Tests: `checkFit` thresholds; downloader (with a fake download fn) — cancel removes the partial file and emits
      state `none`; failure emits `error` with message; chosen model path is remembered in `settings.json`.
- [ ] ModelSetup screen: list with size/RAM/note, recommended badge, warnings, "Use my own .gguf", text explaining that
      chat is unavailable until a model is loaded and that everything runs locally. No download without a click. Commit.

### Task 11: Packaging + CI builds

**Files:** `electron-builder.yml`, `.github/workflows/release.yml`

- [ ] `asarUnpack` node-llama-cpp + `@node-llama-cpp/*`; mac `dmg` (arm64), win `nsis`, linux `AppImage`; unsigned.
- [ ] Workflow on tag `v*` (and manual): build on 3 OS, upload artifacts to a draft GitHub Release.
- [ ] Verify: local `npm run package` → app starts, picks a model, streams. Commit.

### Task 12: README + docs

- [ ] README: what/why, GIF (stream + Stop) and a screenshot of the model choice, how to run (dev, fake engine,
      package), architecture diagram (Mermaid) + process/port explanation, testing, limits (unsigned builds,
      Windows/Linux not hand-tested unless smoke test exists), "Built with Claude Code; designed and reviewed by the author".
- [ ] Self-check: every README claim maps to code. Commit.

## Milestone 6 — publish

- [ ] Tag `v0.1.0`, check release artifacts.

## Milestone 7 — P2P sync between your own devices

**Goal:** your chats on every device you own, synced directly between them with Autobase over Hyperswarm. It
stays off until you turn it on.

**Architecture:** a second utility process (the sync process) owns a Corestore with one Autobase. Devices are
writers, and the view is a Hyperbee of chats, messages, tombstones and devices. Main forwards local chat saves
and deletes to the sync process, writes the remote changes it gets back to the chat files, and pushes them to
the window. Pairing uses `blind-pairing`, and connections use Hyperswarm, with a firewall that accepts only
known devices.

**Tech stack:** autobase 7.28, corestore 7.16, hyperswarm 4.17, hyperbee 2.27, blind-pairing 2.3, hyperdht
(testnet, tests only). The rest is as in v1.

**Spec:** `docs/sync-design.md` (approved 2026-12-07).

### Global constraints (M7)

- No network traffic and no sync process while sync is off.
- Autobase `apply` is deterministic and changes only the view. Operations are JSON, parsed with zod inside
  `apply`, and an invalid one is skipped.
- A deleted chat id is final. A message is written once. Messages sort by `createdAt`, then user before
  assistant, then id.
- Every main ↔ sync message is parsed with a zod schema from `src/shared/sync-protocol.ts`.
- The renderer gets only named operations on `window.api.sync`, and no P2P code runs in the window.
- The native modules (rocksdb-native, sodium-native, udx-native) are in `asarUnpack`. The sync process is ESM,
  like the LLM entry.
- Nothing is copied from closed-source apps. Open-source Holepunch code (such as autopass) may be read as an example but not
  copied.
- Tests never touch the public DHT. They use direct replication streams or `hyperdht/testnet`.
- Work happens on branch `feat/m7-sync`. Merge only with the author's yes.

### Review focus (M7)

1. A device leaves, chats get deleted on the others while it's away, and then it joins again with its old chat
   files. The deleted chats must not come back, and its files for them are removed. (Task 15, Task 17)
2. The sync process crashes or the app quits mid-change. On restart, every local chat is sent again with no
   duplicate messages, because `add-message` for a known id does nothing. (Task 15, Task 17)
3. A wrong, used or expired invite code shows "This code is wrong or has expired" and goes back to off, with no
   endless "joining". (Task 16, Task 19)
4. A chat is deleted on another device while it's open or answering here. It's removed, the answer stops, and
   the answer finishing doesn't write its file again. (Task 18, Task 19)
5. A window reload gets the current sync status at once, not after the next change. (Task 17, Task 19)

### Files (M7)

```
src/shared/sync-protocol.ts   zod schemas + types: main ↔ sync requests/events, SyncStatus, DeviceInfo
src/sync/ops.ts               SyncOp schema + apply rules (pure, on a Hyperbee batch)
src/sync/chat-base.ts         Autobase + Hyperbee view: local chat → ops, read chats/devices, add/remove device
src/sync/network.ts           Hyperswarm join + firewall + online peers; blind-pairing invite and join
src/sync/host.ts              request handling and change diffing; transport-agnostic, like src/llm/host.ts
src/sync/index.ts             utility-process entry: wires parentPort to host
src/main/sync-supervisor.ts   fork/restart, status, key storage (safeStorage), profile data dir
src/main/ipc.ts               + sync:* channels; chat save/remove also forwarded to sync
src/preload/index.ts          + window.api.sync, chats.onRemoteChange
src/renderer/src/store/syncSlice.ts, chatsSlice.ts (+ remoteChatMerged, remoteChatDeleted)
src/renderer/src/components/DevicesPanel.tsx
```

`vitest.config.mts`: add `src/sync/**` to the node project. `electron.vite.config.mts`: the sync entry is
imported as `../sync/index?modulePath`, like the LLM one.

### Milestone 7a — spike (review stop)

### Task 13: Spike: Autobase in a packaged utility process, and removing a lost device

Throwaway code in a folder outside the repo, as in Milestone 0. Only the result is committed.

- [ ] A minimal Electron app with one utility process (ESM) that opens Corestore + Autobase (Hyperbee view),
      joins Hyperswarm, and pairs with `blind-pairing`. Package it for Windows (`electron-builder --dir`,
      native modules in `asarUnpack`).
- [ ] Run two packaged instances with different data folders. Pair with a code and sync one entry each way.
      Expected: each instance logs the other's entry.
- [ ] Node script, no network, three bases linked by direct replication streams: add C, then make C disappear
      for good. B removes C. A and B keep writing, and a new device D is added and catches up. Try the indexer
      setups: all indexers, first device only, and indexers kept odd. Record which setup lets this finish, and
      whether writes are still applied while the signed length stalls.
- [ ] Write a "Spike result" section in `docs/sync-design.md`: versions, pass or fail per point, the indexer
      choice and why, and the asarUnpack list. Commit it on `feat/m7-sync`. **Review stop.** If the packaged run
      fails, stop and let the author choose between running sync in main and Hypercore per device.

### Milestone 7b — build (review stop)

### Task 14: Sync protocol

**Files:** `src/shared/sync-protocol.ts`, `src/shared/sync-protocol.test.ts`
**Produces:**

```ts
type DeviceInfo = { writerKey: string; name: string; thisDevice: boolean; online: boolean }
type SyncStatus =
  | { state: 'off' } | { state: 'starting' } | { state: 'joining' }
  | { state: 'on'; devices: DeviceInfo[] }
  | { state: 'removed' }                          // this device was removed by another one
  | { state: 'error'; message: string }
type SyncRequest =
  | { type: 'start'; dataDir: string; deviceName: string; encryptionKey: string | null } // null = create a new base
  | { type: 'join'; dataDir: string; deviceName: string; code: string }
  | { type: 'create-invite' } | { type: 'remove-device'; writerKey: string }
  | { type: 'local-chat'; chat: Chat } | { type: 'local-delete'; chatId: string } | { type: 'leave' }
type SyncEvent =
  | { type: 'status'; status: SyncStatus }
  | { type: 'base-key'; encryptionKey: string }   // after create or join; main stores it
  | { type: 'invite'; code: string; expiresAt: number }
  | { type: 'chat'; chat: Chat } | { type: 'chat-deleted'; chatId: string }
  | { type: 'left' } | { type: 'error'; message: string }
parseSyncRequest(raw: unknown): SyncRequest | null
parseSyncEvent(raw: unknown): SyncEvent | null
```

Keys travel as hex strings. A chat id is checked with `CHAT_ID_PATTERN`, and a chat with `parseChat`.

- [ ] Tests: every variant round-trips. Rejected: an unknown `type`, a chat id with `/`, a malformed chat in
      `local-chat` or `chat`, a non-hex `writerKey`, and an empty `code`. Run `npx vitest run src/shared`
      (expect FAIL, then PASS). Commit.

### Task 15: Chat base: operations and apply rules

**Files:** `src/sync/ops.ts`, `src/sync/chat-base.ts`, `src/sync/chat-base.test.ts`, `vitest.config.mts`
**Consumes:** `Chat`, `parseChat` (`src/shared/chat.ts`); the indexer setup from the spike result.
**Produces:**

```ts
type SyncOp =
  | { type: 'add-device'; writerKey: string; name: string; swarmKey: string }
  | { type: 'remove-device'; writerKey: string }
  | { type: 'put-chat'; id: string; title: string; createdAt: number; updatedAt: number }
  | { type: 'add-message'; chatId: string; message: Message }
  | { type: 'delete-chat'; chatId: string; at: number }
type Device = { writerKey: string; name: string; swarmKey: string }
openChatBase(store: Corestore, opts: { key: Buffer | null; encryptionKey: Buffer }): Promise<ChatBase>
interface ChatBase {
  readonly key: Buffer; readonly discoveryKey: Buffer; readonly localWriterKey: Buffer; readonly writable: boolean
  saveLocalChat(chat: Chat): Promise<void>      // appends only what the view lacks
  deleteChat(chatId: string): Promise<void>
  addDevice(device: Device): Promise<void>
  removeDevice(writerKey: string): Promise<void>
  chats(): Promise<Chat[]>                      // assembled from the view, messages in the sort order
  isDeleted(chatId: string): Promise<boolean>
  devices(): Promise<Device[]>
  replicate(stream: unknown): unknown           // Autobase replicate, for network.ts and tests
  on(event: 'update' | 'unwritable', listener: () => void): void
  close(): Promise<void>
}
```

View keys (Hyperbee, JSON values): `chats/<id>`, `messages/<chatId>/<createdAt padded to 15 digits>/<0 user |
1 assistant>/<messageId>`, `deleted/<chatId>`, `devices/<writerKey>`.

- [ ] Tests in temp folders. Bases are linked with direct streams (`a.replicate(true)` piped to
      `b.replicate(false)`), then `await base.update()`.
  - Both write offline, then connect: `chats()` is equal on both, and every message appears once.
  - A question and its answer with the same `createdAt`: the question comes first.
  - Delete, then a late `add-message` and `put-chat` from the other device: the chat stays deleted.
  - Title is last writer wins by `updatedAt`, with ties broken by writer key.
  - An invalid op, such as `{type:'nope'}` or a bad chat id, is skipped and the view is unchanged.
  - After `remove-device`, that writer's later ops change nothing.
  - **Lost device:** three bases, C closed for good, B removes C, A and B keep syncing, and D added later
    catches up.
  - **Review focus 1:** a base that left joins again and calls `saveLocalChat` for a chat the others
    deleted: the chat stays deleted.
  - **Review focus 2:** `saveLocalChat` twice with the same chat appends nothing the second time (the
    local writer length is unchanged).
- [ ] Implement. `saveLocalChat` compares the chat with the view: `put-chat` if the title or `updatedAt`
      changed, then `add-message` for each missing message id. Run `npx vitest run src/sync`
      (expect FAIL, then PASS). Commit.

### Task 16: Network: swarm, firewall, pairing

**Files:** `src/sync/network.ts`, `src/sync/network.test.ts`
**Consumes:** `ChatBase` (Task 15).
**Produces:**

```ts
createNetwork(deps: { swarm: Hyperswarm; base: ChatBase; allowed: () => Promise<Set<string>> }): Network
interface Network {
  onlineSwarmKeys(): Set<string>
  onOnlineChange(listener: () => void): void
  createInvite(): Promise<{ code: string; expiresAt: number }>   // valid once, 10 minutes, while this app runs
  close(): Promise<void>
}
joinWithCode(swarm: Hyperswarm, code: string, me: { writerKey: string; swarmKey: string; name: string }):
  Promise<{ key: Buffer; encryptionKey: Buffer }>                // rejects with InviteError on a bad code
class InviteError extends Error {}                               // message: "This code is wrong or has expired"
```

- [ ] Tests on `hyperdht/testnet` with a swarm per device: invite, join, then the joiner's writer is added and
      a chat written by A appears on B. A used invite and an expired one (fake clock) reject with
      `InviteError`, and so do a mistyped code and code text with spaces or wrong case. A peer whose swarm key
      is not in `devices/` is dropped by the firewall. After `remove-device` for an online peer, the
      connection stays open until that peer has the removal, then drops. Online keys update on connect and
      disconnect. Run
      `npx vitest run src/sync/network.test.ts` (expect FAIL, then PASS). Commit.

### Task 17: Sync host, process entry, supervisor

**Files:** `src/sync/host.ts` (+ test), `src/sync/index.ts`, `src/main/sync-supervisor.ts` (+ test),
`electron.vite.config.mts`
**Consumes:** Tasks 14–16.
**Produces:**

```ts
createSyncHost(deps: { send: (e: SyncEvent) => void; openStore: (dir: string) => Corestore;
                        createSwarm: () => Hyperswarm }): { handle(request: SyncRequest): Promise<void> }
createSyncSupervisor(deps: { fork: () => ChildLike; onStatus: (s: SyncStatus) => void;
                             onChat: (c: Chat) => void; onChatDeleted: (id: string) => void;
                             keyStore: SyncKeyStore; dataDir: string; deviceName: string }): SyncSupervisor
interface SyncSupervisor { turnOn(): void; join(code: string): void; createInvite(): Promise<{ code: string; expiresAt: number }>;
                           removeDevice(writerKey: string): void; localChat(chat: Chat): void; localDelete(id: string): void;
                           turnOff(): Promise<void>; restart(): void; getStatus(): SyncStatus; startIfEnabled(): void }
interface SyncKeyStore { read(): Promise<string | null>; write(hex: string): Promise<void>; clear(): Promise<void> } // safeStorage file
```

- [ ] Host tests with real bases in temp folders and a fake `send`:
  - `start` with a null key creates a base, emits `base-key`, then `status on` with one device.
  - On `update`, the host compares the chats before and after and emits only the changed `chat` and
    `chat-deleted` events.
  - **Review focus 1:** on start, every local chat sent with `local-chat` that the base says is deleted
    gets a `chat-deleted`.
  - `unwritable` emits `status removed`.
  - `leave` appends `remove-device` for itself, closes the base, deletes `dataDir` and emits `left`.
- [ ] Supervisor tests with a fake child:
  - A crash gives `status error` and `restart()` forks again. **Review focus 2:** after a restart, it sends
    `start`, then every chat again.
  - `getStatus()` returns the last status, for **Review focus 5**.
  - A `base-key` event is stored through `keyStore`, and `turnOff` clears it.
  - Nothing is forked while sync is off.
- [ ] `LOCAL_AI_PROFILE=b` sets `userData` to `<userData>-b` before `app.whenReady` (`src/main/index.ts`). Run
      `npx vitest run src/sync src/main` (expect FAIL, then PASS). Commit.

### Task 18: Main wiring

**Files:** `src/main/ipc.ts` (+ test), `src/main/index.ts`, `src/main/settings.ts` (`syncEnabled`)
**Consumes:** `SyncSupervisor` (Task 17), `ChatStore`.
**Produces:** IPC channels `sync:get-status`, `sync:turn-on`, `sync:join {code}`, `sync:create-invite`,
`sync:remove-device {writerKey}`, `sync:turn-off`, `sync:restart`. Events to the window: `sync:status`, and
`chats:remote-change` carrying `{ type: 'chat'; chat: Chat } | { type: 'deleted'; chatId: string }`.

- [ ] Tests with a fake supervisor and a temp chat store:
  - `chats:save` saves and forwards to `localChat`, and `chats:remove` removes and forwards to
    `localDelete`.
  - A remote `chat` is written to its file and sent to the window, and is not forwarded back.
  - A remote deletion removes the file. **Review focus 4:** a later `chats:save` for that id is ignored.
  - Every `sync:*` argument is checked: a non-string code and a bad writer key throw.
  - Untrusted senders are refused.
- [ ] Wire it up in `index.ts`: `startIfEnabled()` on start, stop on `will-quit`, and status sent on
      `did-finish-load`. Run `npx vitest run src/main` (expect FAIL, then PASS). Commit.

### Task 19: Window: API, store, Devices panel

**Files:** `src/shared/api.ts`, `src/preload/index.ts`, `src/renderer/src/store/{syncSlice,chatsSlice,listeners}.ts`,
`src/renderer/src/components/DevicesPanel.tsx` (+ tests), `Sidebar.tsx` (opens the panel), `StatusBar.tsx`
(sync line)
**Produces:**

```ts
window.api.sync: { onStatus(l: (s: SyncStatus) => void): () => void; turnOn(): Promise<void>; join(code: string): Promise<void>;
                   createInvite(): Promise<{ code: string; expiresAt: number }>; removeDevice(writerKey: string): Promise<void>;
                   turnOff(): Promise<void>; restart(): Promise<void> }
window.api.chats.onRemoteChange(l: (c: { type: 'chat'; chat: Chat } | { type: 'deleted'; chatId: string }) => void): () => void
chatsSlice: remoteChatMerged(chat: Chat), remoteChatDeleted(chatId: string)
```

- [ ] Store tests:
  - `remoteChatMerged` adds missing messages by id in the sort order. A streaming message in that chat is
    kept and stays last.
  - `remoteChatDeleted` removes the chat and moves the selection to another chat. **Review focus 4:** if
    that chat is generating, the answer is aborted and nothing is saved for it.
  - Neither action triggers the save listener.
- [ ] Devices panel (RTL with a fake `window.api`):
  - Off shows "Turn on sync" and "Join with code".
  - On lists devices with "this device", an online dot and Remove (not on this device), plus
    "Invite a device", which shows the code and its expiry.
  - **Review focus 3:** a join error shows "This code is wrong or has expired" and the panel is back to off.
  - `removed` shows "This device was removed from sync".
  - **Review focus 5:** the status arrives on mount.
  - The status bar shows "Synced · 1 other device online" or "No other device online".
- [ ] Run `npx vitest run src/renderer` (expect FAIL, then PASS). Commit.

### Task 20: Packaging, CI, docs, walkthrough

**Files:** `electron-builder.yml`, `.github/workflows/ci.yml`, `scripts/check-native.mjs`, `README.md`,
`docs/design.md`

- [ ] `asarUnpack` gets the spike's list (rocksdb-native, sodium-native, udx-native, and whatever loads them).
      Check with `npm run package:dir`: the app starts, and sync turns on and pairs with a second instance
      started with `LOCAL_AI_PROFILE=b`.
- [ ] CI job `native-smoke` on three systems: `package:dir`, then the packaged executable with
      `ELECTRON_RUN_AS_NODE=1` runs `scripts/check-native.mjs`. The script loads the unpacked native modules
      and opens and closes a Corestore in a temp folder. Expected: exit 0 on all three.
- [ ] README: a "Sync between your devices" section covering:
  - how to pair, remove a device and turn sync off;
  - what goes over the network and who sees what (the IP and topic hash on the DHT; contents are
    encrypted);
  - the limits: both devices online at once; some networks block hole punching; a removed device keeps
    what it has and doesn't learn about an offline removal;
  - the demo with two profiles.
  - Change the first line so it no longer says "Nothing you type leaves it" unconditionally.
  - `docs/design.md`: move P2P sync from Non-goals to a link to `docs/sync-design.md`.
- [ ] Self-check: every README claim maps to code. Full check: format:check, lint, typecheck, test and build
      (`npm run <script>` each). Rebase `feat/m7-sync` on `origin/main` (not pushed before, so nothing shared
      changes), then push the branch and open a PR. CI must be green on all three systems. Commit.
- [ ] Walkthrough `learn/m7-sync.html`:
  - the line map of a chat syncing from device A to device B;
  - each stop with real code;
  - interview ideas: why Autobase and why a deterministic apply, the indexer choice, tombstones, the
    firewall;
  - weak spots and exercises.
  - Add it to `learn/index.html` and to every page's menu. Back it up to
    `pet-projects/local-ai-desktop-learn/` in the private notes repo, then commit and push there.
    **Review stop.**

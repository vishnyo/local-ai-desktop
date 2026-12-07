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

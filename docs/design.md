# local-ai-desktop — design (v1)

Date: 2026-12-06. Status: approved.

## Intent and why

A desktop chat with a local LLM: nothing leaves the machine. Built as a small but real piece of engineering
(process isolation, typed IPC, cancellation, state design, rendering performance, tests, CI), not a demo.

Success = a reader of this repo sees in a couple of minutes: tokens streaming and Stop working (GIF),
a clear architecture section, strict TypeScript, green CI and real tests.

## Goals (v1)

1. Electron + React + TypeScript (strict) app; renderer has no Node access (contextIsolation, sandbox,
   nodeIntegration off); a small typed preload API via contextBridge.
2. Local LLM through node-llama-cpp, outside the renderer. Tokens stream to the UI; Stop cancels and keeps
   the partial answer; the UI stays smooth while generating.
3. First run: nothing is downloaded automatically. The user sees a short list of models to choose from
   (one marked "recommended") with size, RAM and disk needs, or picks an own `.gguf` file. The screen explains
   what does not work until a model is chosen and loaded (chat is disabled, no answers, nothing leaves the machine)
   and what a weak machine means for the chosen model (slow answers, may not load if RAM is too low).
   Download starts only after the user chooses; progress and cancel are shown.
4. Several chats; history saved locally and restored on restart.
5. Redux Toolkit store with an explicit generation state machine.
6. Vitest unit + component tests that run without a model (fake engine). ESLint, typecheck.
7. GitHub Actions: lint, typecheck, tests on macOS/Windows/Linux; unsigned installers for all 3 built in CI.
8. README: what/why/how to run, architecture diagram, GIF/screenshot, honest limits.

## Non-goals (v1)

P2P sync (Hyperswarm) — candidate for v2. RAG/files, voice, images, several models at once, cloud APIs,
code signing/notarization, auto-update, settings beyond temperature/max tokens.

## Anti-goals (failure even if it works)

- Code or structure copied from other (closed-source) products. Written from scratch.
- README claiming something not built.
- Renderer with Node/ipcRenderer access; a generic "invoke any channel" bridge.
- A re-render per token (janky UI on long answers).

## Constraints

- Versions (npm, 2026-12-06): electron 45.6, electron-vite 6.0, electron-builder 26.18, node-llama-cpp 3.22,
  react 19.3, @reduxjs/toolkit 2.16, vitest 5.1, vite 8.4. Check current docs before using each API.
- node-llama-cpp docs: supported in the Electron main process; must not be bundled (external) and its native
  binaries must stay outside asar (asarUnpack). In Electron it never builds from source → prebuilt binaries only.
- Manual testing is possible only on macOS (Apple Silicon). Windows/Linux: CI tests + built installers, not
  hand-tested — README says so.

## Approaches considered (for where the model runs)

- **A. Utility process (chosen, if the spike passes).** `utilityProcess.fork` runs node-llama-cpp. A model crash
  or out-of-memory kills only that process; main restarts it and the UI shows "model crashed, restart".
  Main keeps window/persistence work free. Docs do not list utility process as supported → spike first.
- **B. Main process (fallback).** Officially supported, simpler. Inference runs on native threads, so main stays
  responsive, but a native crash takes the whole app down. Used if the spike fails; README explains why.
- C. Renderer / Web Worker — not possible (docs: crashes the renderer). Ruled out.

## Spike result (2026-12-06)

Approach A works. A packaged macOS arm64 build (electron 45.6.1, electron-builder 26.18, node-llama-cpp 3.22.4,
app.asar with `node-llama-cpp` and `@node-llama-cpp/*` in `asarUnpack`) forked an ESM utility process that loaded
SmolLM2-135M (Q8_0) on Metal, streamed 41 chunks over a `MessageChannelMain` port and stopped on abort with the
partial answer kept (`stopOnAbortSignal`). Not checked: Windows/Linux, a quarantined (downloaded) unsigned build.

## Architecture

```
Renderer (React + RTK)  ──preload API (contextBridge)──  MessagePort  ──►  LLM utility process (node-llama-cpp)
        │                                                                     ▲
        └── ipc invoke (chats, model files) ──► Main process ── fork, restart, hands out ports
```

- **Main**: creates the window, forks/restarts the LLM process, creates a `MessageChannelMain` and gives one port to
  the LLM process and one to the preload, so tokens go renderer↔LLM directly, not through main. Main also owns
  persistence (chats, settings) and model files (download, file picker) via a few `ipcMain.handle` channels.
- **Preload**: keeps the port and raw ipc private; exposes a narrow typed `window.api` (`chats.*`, `model.*`,
  `llm.generate(request, onEvent)`, `llm.stop(id)`).
- **Protocol** (`src/shared/protocol.ts`): discriminated unions with a request id. Requests: `load`, `generate`,
  `abort`. Events: `loaded`, `chunk`, `done {reason: 'finished' | 'stopped' | 'error', stats}`, `error`.
  Every incoming message is validated at the boundary (zod) before use.
- **LLM process**: an `LlmEngine` interface with two implementations: `NodeLlamaEngine` (real) and `FakeEngine`
  (scripted tokens with delays, for tests and for running the UI without a model). One generation at a time;
  `generate` while busy → error event. Stop = `AbortController` with `stopOnAbortSignal` so the partial answer is kept.
- **Rendering performance**: chunks are buffered and flushed to the store at most once per animation frame;
  the message list memoizes finished messages so only the streaming one re-renders. A small dev overlay shows
  tokens/s (real number from `done.stats`).
- **State (RTK)**: `chats` (entity adapter: chats, messages), `generation` (state machine:
  `idle → generating → stopping → idle`, plus `error`; illegal transitions ignored and tested), `model`
  (`none | downloading(progress) | loading | ready | crashed`). Persistence is a listener middleware that saves a chat
  after a generation ends (not per token).
- **Persistence**: one JSON file per chat in `userData/chats`, written by main with atomic write (temp file + rename);
  a schema version field for later migrations. Models in `userData/models`.
- **Model choice and download**: a small built-in catalog (2–3 small instruct GGUF models chosen at build time,
  one marked recommended), each with size, minimum RAM and a one-line note. The first-run screen lists them plus
  "use my own .gguf"; no download without the user's choice. Until a model is ready the app explains what is
  unavailable (chat input disabled with the reason) and warns when the machine's RAM or free disk is below the
  chosen model's needs. Download via node-llama-cpp's downloader (`createModelDownloader`/`resolveModelFile`,
  check docs), progress events to the UI, cancel supported.

## Tests (Vitest)

- Reducers and the generation state machine (incl. illegal transitions).
- Protocol validation (bad messages rejected).
- Chunk batcher (many chunks → one flush per frame; flush on done).
- LLM process logic with `FakeEngine`: stream, stop keeps partial, busy error, crash → error event.
- Persistence: atomic write, load, corrupt file skipped with an error, in a temp dir.
- Component tests (React Testing Library): send → streaming text appears → Stop → partial answer stays.
- Not in v1: end-to-end tests of the packaged app (Playwright for Electron) — possible later.

## Milestones (each ends with a check and a review stop)

0. Spike: node-llama-cpp in a utility process on macOS → decide A or B. Throwaway.
1. Scaffold: electron-vite + React + TS strict, ESLint, Vitest, secure window, typed preload; CI lint/typecheck/test.
2. LLM process + protocol + FakeEngine + streaming to UI + Stop (works without a model).
3. Real engine: model download / file picker, load, generate with the real model.
4. Chats + persistence + RTK slices + listener middleware.
5. Packaging: electron-builder config, CI builds for 3 OS; README with GIF and architecture.
6. Publish: make the repository public, tag `v0.1.0`.

## Process decisions (2026-12-06)

- CI runs from the first milestone, on macOS, Windows and Linux. At first pull requests ran on Linux only; since
  2026-12-07 they run all three, so a bug on one platform shows up before the merge.
- AI help is shown openly: commits carry `Co-Authored-By: Claude`; the README says the app was built with
  Claude Code, with every milestone designed and reviewed by the author.
- Milestones are built in order; each ends with a review before the next one starts.

## Implementation calls

- Spike passes only if a **packaged** macOS build loads a model in the utility process and streams tokens.
- CI smoke test per OS that loads a tiny GGUF in the LLM process, if it fits cheaply; otherwise README says
  Windows/Linux runtime is untested.
- Priority if something must be cut: streaming + Stop, tests, README/GIF first; 3-OS installers last.
- electron-vite (dev/build) + electron-builder (packaging, as in the original plan).
- zod for boundary validation; JSON files instead of SQLite (no second native module).
- Plain CSS modules, no UI kit; simple clean UI with light/dark.
- Exact model, ESLint config and TS version (TS 7 if typescript-eslint supports it, else latest 5.x/6.x).
- License: MIT.

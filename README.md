# Local AI Desktop

A desktop chat with a language model that runs on your own computer. Nothing you type leaves it.
Electron, React, TypeScript, [node-llama-cpp](https://github.com/withcatai/node-llama-cpp) (llama.cpp).

![Answer streaming in, then Stop keeps the partial answer](docs/images/stream-and-stop.gif)

- **Streaming with Stop.** Tokens appear as the model writes them. Stop ends the answer and keeps what was written.
- **A separate process for the model.** The model runs in its own process. If it crashes, the window stays up
  and offers Restart.
- **Your choice of model.** Nothing downloads until you choose. Pick one of three small models (1–2.4 GB,
  Apache 2.0 / MIT licenses) or your own `.gguf` file. The app warns when the computer has too little RAM or disk.
- **Several chats, saved locally**, one JSON file per chat, restored on the next start.

![Choosing a model on first start](docs/images/model-choice.png)

## Run

Needs Node 24 (see `.nvmrc`).

```bash
npm install
npm run dev
```

On first start the app shows the model list. **Download** puts the model in the app's data folder and loads it.
**Use my own .gguf file…** loads a file you already have. The choice is remembered.

For development there are two shortcuts that skip the choice:

```bash
LLM_ENGINE=fake npm run dev                              # no model: a fake engine streams a scripted reply
LLM_MODEL_PATH=/path/to/model.gguf npm run dev           # load this file instead of the remembered one
```

On Windows (PowerShell): `$env:LLM_ENGINE='fake'; npm run dev`.

### Installers

```bash
npm run package        # installer for this OS in release/ (dmg on macOS, NSIS .exe on Windows, AppImage on Linux)
npm run package:dir    # unpacked app only, quicker to try
```

The [Release workflow](.github/workflows/release.yml) builds all three on a `v*` tag and attaches them to a
draft GitHub Release.

## How it works

```mermaid
flowchart LR
  subgraph Renderer["Window (renderer)"]
    UI["React + Redux Toolkit"]
  end
  subgraph Preload
    API["window.api"]
  end
  subgraph Main["Main process"]
    SUP["LLM supervisor"]
    FILES["chats, settings,<br/>model files"]
  end
  subgraph LLM["LLM utility process"]
    HOST["host: one answer at a time"]
    ENGINE["node-llama-cpp"]
  end

  UI --> API
  API -- "ipc invoke: chats, model choice" --> FILES
  API <-- "MessagePort: generate / abort / chunk / done" --> HOST
  SUP -- "fork, load model,<br/>hand out the ports" --> HOST
  HOST --> ENGINE
```

Three processes, each with one job:

- **Main** creates the window, keeps chats, settings and model files on disk, and supervises the LLM process.
  It starts the process with `utilityProcess.fork` and restarts it after a crash. It creates a
  `MessageChannelMain` and gives one end to the LLM process and the other to the window.
- **The LLM process** runs node-llama-cpp. Because it is a separate process, a crash or out-of-memory in the
  model ends only that process: main notices the exit and the window shows Restart.
- **The window** sends `generate` and `abort` straight to the LLM process over that port, and the chunks come back
  the same way. Main is not in the token path at all. It only uses its own channel to the LLM process
  (`parentPort`) to load a model.

A few rules hold everywhere:

- **Typed messages, checked at every boundary.** Every message is a discriminated union in
  [`src/shared/protocol.ts`](src/shared/protocol.ts). Whatever arrives from another process is parsed with zod
  before use, because the other side is a separate program.
- **A locked-down window.** The renderer has no Node.js: `contextIsolation`, `sandbox`, no `nodeIntegration`, a
  Content Security Policy, and no new windows or navigation. It gets a small typed `window.api` with named
  operations, never a raw `ipcRenderer`. Main answers only the app's own window. The renderer never sends a file
  path to load: model paths come only from main's file dialog or its own model list.
- **No re-render per token.** Chunks are collected and written to the store at most once per animation frame. In
  the message list only the message that is streaming re-renders; finished ones are memoized.
- **An explicit state machine.** Generation moves `idle → generating → stopping → idle`, and an illegal
  transition (Stop while idle, a second start) is ignored. Chunks carry the request id, so switching chats while
  an answer streams does not move the text to the wrong chat.
- **Files that survive a crash.** Chats and settings are written to a temp file and then renamed over the old
  one, so a crash mid-write leaves the old version intact. A damaged or unknown chat file is skipped, and the
  others still load.
- **Downloads leave nothing half-written.** A model downloads into a temp folder and moves next to the other models
  only when complete. Cancel or a failure deletes the folder.

More detail: [docs/design.md](docs/design.md) (design and decisions), [docs/plan.md](docs/plan.md)
(the build plan, milestone by milestone).

## Checks

```bash
npm run lint
npm run typecheck
npm test
LLM_TEST_MODEL=./models/hf_bartowski_SmolLM2-135M-Instruct.Q8_0.gguf npm test   # also runs the real-model tests
```

The unit and component tests run without a model: a fake engine stands in for node-llama-cpp. They cover the
protocol, the LLM host (stream, stop, busy, failure), the supervisor, chat and settings files, model download
(cancel, failure, progress), the store, and the UI with React Testing Library. The real-model tests need a model
file; get one with
`npx node-llama-cpp pull --dir ./models hf:bartowski/SmolLM2-135M-Instruct-GGUF:Q8_0` (about 140 MB).

[CI](.github/workflows/ci.yml) runs format check, lint, typecheck, tests and build on every pull request (Linux),
and on macOS, Windows and Linux on `main`. On the same platforms it also loads that 140 MB model in the real
engine and streams and stops an answer.

## Limits

- **Unsigned installers.** macOS (Apple Silicon only) blocks the first open; allow it in System Settings →
  Privacy & Security → Open Anyway. Windows SmartScreen asks too: More info → Run anyway.
- **What was tried by hand.** Windows 11: dev and the packaged app, on an NVIDIA GPU. macOS: the packaged spike build
  ran on Apple Silicon, but this version's dmg has not been tried by hand yet. Linux: only CI (tests and the
  real-model smoke test).
- **No CUDA in the installers.** That saves about 500 MB. NVIDIA and AMD GPUs run through Vulkan instead; without
  a supported GPU the CPU runs the model. With Vulkan, the very first answer on a computer can take a while (the
  driver compiles its shaders once).
- **Small models give modest answers.** They fit on most computers but are no match for large cloud models.
- **One model and one answer at a time.** No auto-update, no settings beyond the model.

## Built with Claude Code

Built with [Claude Code](https://claude.com/claude-code). Every milestone was designed and reviewed by the author.
Commits carry a `Co-Authored-By: Claude` line.

## License

MIT

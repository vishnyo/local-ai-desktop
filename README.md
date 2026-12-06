# Local AI Desktop

A desktop chat with a language model that runs on your own computer. Electron, React, TypeScript.

> **Work in progress.** Built so far: a secure Electron window, a separate LLM process that streams an
> answer straight to the window with a working Stop, strict TypeScript, lint, tests and CI.
> The model in this build is a **fake engine** (it streams a scripted reply); real local models, saved chats
> and the model picker are being built — see [docs/design.md](docs/design.md) and [docs/plan.md](docs/plan.md).

## Run

```bash
npm install
LLM_ENGINE=fake npm run dev
```

On Windows (PowerShell): `$env:LLM_ENGINE='fake'; npm run dev`. Without `LLM_ENGINE=fake` the window opens,
but there is no model to talk to yet.

## Checks

```bash
npm run lint
npm run typecheck
npm test
```

## License

MIT

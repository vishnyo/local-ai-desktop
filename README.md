# Local AI Desktop

A desktop chat with a language model that runs on your own computer. Electron, React, TypeScript.

> **Work in progress.** Built so far: a secure Electron window, a separate LLM process that runs a local
> GGUF model with [node-llama-cpp](https://github.com/withcatai/node-llama-cpp) and streams the answer
> straight to the window, a working Stop, and a Restart button if the model process crashes. Strict
> TypeScript, lint, tests and CI. Saved chats and a model picker are being built — see
> [docs/design.md](docs/design.md) and [docs/plan.md](docs/plan.md).

## Run

```bash
npm install
npx node-llama-cpp pull --dir ./models hf:bartowski/SmolLM2-135M-Instruct-GGUF:Q8_0
LLM_MODEL_PATH=./models/hf_bartowski_SmolLM2-135M-Instruct.Q8_0.gguf npm run dev
```

SmolLM2-135M is tiny (about 140 MB), so it is fast to try but its answers are weak; any GGUF chat model works
the same way. Until the model picker exists, the model path comes from `LLM_MODEL_PATH`.

On Windows (PowerShell): `$env:LLM_MODEL_PATH='.\models\hf_bartowski_SmolLM2-135M-Instruct.Q8_0.gguf'; npm run dev`.

Without a model, `LLM_ENGINE=fake npm run dev` uses a fake engine that streams a scripted reply.

## Checks

```bash
npm run lint
npm run typecheck
npm test
LLM_TEST_MODEL=./models/hf_bartowski_SmolLM2-135M-Instruct.Q8_0.gguf npm test   # also runs the real-model tests
```

## License

MIT

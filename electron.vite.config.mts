import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    // ESM output: node-llama-cpp (used by the LLM process entry) is ESM-only.
    build: { rollupOptions: { output: { format: 'es' } } }
  },
  // Preload stays CommonJS: sandboxed preload scripts cannot be ES modules.
  preload: {},
  renderer: {
    resolve: { alias: { '@renderer': resolve('src/renderer/src') } },
    plugins: [react()]
  }
})

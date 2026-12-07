import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  MessageChannelMain,
  type IpcMainInvokeEvent,
  session,
  shell,
  utilityProcess
} from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import llmEntry from '../llm/index?modulePath'
import { createChatStore } from './chat-store'
import { registerIpc } from './ipc'
import { createLlmSupervisor } from './llm-supervisor'
import { createModelFiles, readSystemInfo } from './model-files'
import { downloadWithNodeLlama } from './node-llama-download'
import { createSettingsStore } from './settings'
import { isAllowedNavigation, isExternalWebLink, secureWebPreferences } from './window-security'

const devServerUrl = process.env['ELECTRON_RENDERER_URL']
let mainWindow: BrowserWindow | null = null

const llm = createLlmSupervisor({
  fork: () => utilityProcess.fork(llmEntry, [], { serviceName: 'llm', stdio: 'inherit' }),
  createChannel: () => new MessageChannelMain(),
  sendPortToRenderer: (port) => mainWindow?.webContents.postMessage('llm:port', null, [port]),
  onStatus: (status) => mainWindow?.webContents.send('model:status', status)
})

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: 'Local AI Desktop',
    webPreferences: secureWebPreferences(join(import.meta.dirname, '../preload/index.js'))
  })

  const indexFile = join(import.meta.dirname, '../renderer/index.html')
  const appUrl = devServerUrl ?? pathToFileURL(indexFile).href

  window.once('ready-to-show', () => window.show())
  // A page load (first open or reload) starts a fresh preload, which needs its own port.
  window.webContents.on('did-finish-load', () => llm.connectRenderer())
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })
  mainWindow = window

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalWebLink(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, appUrl)) event.preventDefault()
  })

  if (devServerUrl) void window.loadURL(devServerUrl)
  else void window.loadFile(indexFile)
}

async function pickModelFile(): Promise<string | null> {
  const options = {
    title: 'Choose a GGUF model',
    properties: ['openFile' as const],
    filters: [{ name: 'GGUF model', extensions: ['gguf'] }]
  }
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)
  return result.canceled ? null : (result.filePaths[0] ?? null)
}

void app.whenReady().then(async () => {
  // The app never needs camera, microphone, notifications, etc.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false)
  )

  const userData = app.getPath('userData')
  const modelsDir = join(userData, 'models')
  const modelFiles = createModelFiles({
    modelsDir,
    download: downloadWithNodeLlama,
    systemInfo: () => readSystemInfo(modelsDir),
    settings: createSettingsStore(join(userData, 'settings.json')),
    load: (modelPath) => llm.load(modelPath),
    onProgress: (progress) => mainWindow?.webContents.send('model:download-progress', progress),
    pickFile: pickModelFile
  })

  registerIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    isTrusted: (event: IpcMainInvokeEvent) => event.sender === mainWindow?.webContents,
    chats: createChatStore(join(userData, 'chats')),
    llm,
    modelFiles
  })

  llm.start()
  // The fake engine and LLM_MODEL_PATH are for development; users get the model they chose last time.
  const modelPath =
    process.env['LLM_ENGINE'] === 'fake'
      ? 'fake'
      : (process.env['LLM_MODEL_PATH'] ?? (await modelFiles.rememberedModel()))
  if (modelPath) llm.load(modelPath)

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => llm.stop())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

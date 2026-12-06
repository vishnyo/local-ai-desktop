import {
  app,
  BrowserWindow,
  ipcMain,
  MessageChannelMain,
  session,
  shell,
  utilityProcess
} from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import llmEntry from '../llm/index?modulePath'
import { createLlmSupervisor } from './llm-supervisor'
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

void app.whenReady().then(() => {
  // The app never needs camera, microphone, notifications, etc.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false)
  )

  ipcMain.handle('model:get-status', () => llm.getStatus())
  llm.start()
  // Until the model picker exists, the fake engine is the only model; it is loaded right away.
  if (process.env['LLM_ENGINE'] === 'fake') llm.load('fake')

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => llm.stop())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

import { activeServers } from '../shared/servers'
import { terminalAction, closeTerminal } from './terminal'
import { updates } from './updates'
import { app, net, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { realpath } from 'node:fs/promises'
import {
  prefs,
  loadSettings,
  saveSettings,
  saveTheme,
  saveFolder,
  credentials,
  registration,
  changeServer,
  listModels,
  redactSaved,
} from './preferences'
import { createRuntimeClient } from './runtime-client'
import { listEntries, openCitation, readDocument, readPreview, saveDocument } from './workspace'
import type { Commands } from '../shared/api'

const root = import.meta.dirname
let window: BrowserWindow
const runtime = createRuntimeClient((event) => {
  if (!window.isDestroyed()) window.webContents.send('activity', event)
})

type Actions = {
  [K in keyof Commands]: (input: Commands[K][0]) => Commands[K][1] | Promise<Commands[K][1]>
}
const actions: Actions = {
  ...updates(
    app.getVersion(),
    (url, init) => net.fetch(url, init),
    (url) => shell.openExternal(url),
  ),
  terminal: (input) => terminalAction(window, prefs.folder, input),
  models: listModels,
  theme: async (theme) => {
    await saveTheme(theme)
    nativeTheme.themeSource = theme
  },
  preferences: () => prefs,
  save: async (input) => {
    const saved = await saveSettings(input)
    nativeTheme.themeSource = saved.theme
    return saved
  },
  servers: async (change) => {
    const previous = prefs.servers.find((s) => s.id === ('remove' in change ? change.remove : change.id))
    const result = await changeServer(change)
    if (previous) await runtime.request({ name: 'changedServer', payload: previous.name })
    return result
  },
  inspect: (server) => runtime.request({ name: 'inspect', payload: registration(server) }),
  instructions: (request) =>
    runtime.request({ name: 'instructions', payload: { request, folder: prefs.folder } }),
  async choose() {
    const choice = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
    if (choice.canceled || !choice.filePaths[0]) return ''
    const folder = await realpath(choice.filePaths[0])
    await saveFolder(folder)
    return folder
  },
  list: (path) => listEntries(prefs.folder, path),
  read: (path) => readDocument(prefs.folder, path),
  preview: (path) => readPreview(prefs.folder, path),
  citation: (href) => openCitation(prefs.folder, href, (target) => shell.openPath(target)),
  write: (input) => saveDocument(prefs.folder, input),
  history: () => (prefs.folder ? runtime.request({ name: 'history', payload: prefs.folder }) : []),
  remove: (session) => runtime.request({ name: 'remove', payload: { session, folder: prefs.folder } }),
  outputs: (args) => runtime.request({ name: 'outputs', payload: { ...args, folder: prefs.folder } }),
  page: (args) => runtime.request({ name: 'page', payload: { ...args, folder: prefs.folder } }),
  notebookHistory: (args) =>
    runtime.request({ name: 'notebookHistory', payload: { ...args, folder: prefs.folder } }),
  notes: (args) => runtime.request({ name: 'notes', payload: { ...args, folder: prefs.folder } }),
  async messages(payload) {
    const result = await runtime.request({ name: 'messages', payload })
    for (const row of result.rows) {
      if (row.role === 'error') row.text = redactSaved(row.text)
      if (row.agent?.report && row.agent.status === 'Failed')
        row.agent.report = redactSaved(row.agent.report)
    }
    return result
  },
  turn: (input) => {
    const profile = prefs.profiles.find((p) => p.id === prefs.selected)
    if (!profile || !prefs.folder || !input.prompt.trim() || !['plan', 'act'].includes(input.mode))
      throw Error('Select a folder and model and enter a prompt.')
    const folder = prefs.folder
    const servers = profile.advanced.textOnly
      ? []
      : activeServers(prefs.servers, folder).map(registration)
    return runtime.request({
      name: 'turn',
      payload: {
        ...input,
        folder,
        servers,
        profile,
        ...credentials(profile),
        approval: prefs.approval,
      },
    })
  },
  stopAgent: (payload) => runtime.request({ name: 'stopAgent', payload }),
  abort: () => runtime.request({ name: 'abort' }),
  answer: (payload) => runtime.request({ name: 'answer', payload }),
  approve: (payload) => runtime.request({ name: 'approve', payload }),
}
app.setName('ClineGUI')
async function start() {
  await app.whenReady()
  // Windows can launch from a short TEMP path (e.g. RUNNER~1). Chromium
  // expands it, so use the same canonical URL for loading and IPC validation.
  const pageUrl = pathToFileURL(await realpath(join(root, 'index.html'))).href
  await loadSettings()
  nativeTheme.themeSource = prefs.theme
  window = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 880,
    minHeight: 620,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000' : '#fff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(root, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  window.removeMenu()
  window.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      buttons: ['Keep editing', 'Discard edits'],
      message: 'Close without saving the open file?',
      cancelId: 0,
      defaultId: 0,
    })
    if (choice === 1) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  )
  ipcMain.handle('desktop', (event, name: string, arg) => {
    if (
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== pageUrl ||
      !Object.hasOwn(actions, name)
    )
      throw Error('Unknown request')
    return (actions[name as keyof Commands] as (input: unknown) => unknown)(arg)
  })
  await window.loadURL(pageUrl)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  start().catch((e) => {
    dialog.showErrorBox('Unable to start ClineGUI', e.message)
    app.quit()
  })
}
app.on('window-all-closed', async () => {
  closeTerminal()
  await runtime.shutdown()
  app.quit()
})

import { activeServers } from '../shared/servers'
import { terminalAction, closeTerminal } from './terminal'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import {
  prefs,
  loadSettings,
  saveSettings,
  saveFolder,
  credentials,
  registration,
  changeServer,
  listModels,
  redactSaved,
} from './preferences'
import { createRuntimeClient } from './runtime-client'
import { listEntries, readDocument, saveDocument } from './workspace'
import type { Commands } from '../shared/api'

const root = import.meta.dirname
let window: BrowserWindow
const portableDir = process.platform === 'win32' && app.isPackaged && process.env.PORTABLE_EXECUTABLE_DIR
const runtime = createRuntimeClient((event) => {
  if (!window.isDestroyed()) window.webContents.send('activity', event)
}, !!portableDir)

type Actions = {
  [K in keyof Commands]: (input: Commands[K][0]) => Commands[K][1] | Promise<Commands[K][1]>
}
const actions: Actions = {
  terminal: (input) => terminalAction(window, prefs.folder, input),
  models: listModels,
  preferences: () => prefs,
  save: saveSettings,
  servers: changeServer,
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
  write: (input) => saveDocument(prefs.folder, input),
  history: () => (prefs.folder ? runtime.request({ name: 'history', payload: prefs.folder }) : []),
  remove: (payload) => runtime.request({ name: 'remove', payload }),
  async messages(payload) {
    const result = await runtime.request({ name: 'messages', payload })
    for (const row of result.rows) if (row.role === 'error') row.text = redactSaved(row.text)
    return result
  },
  turn: (input) => {
    const profile = prefs.profiles.find((p) => p.id === prefs.selected)
    if (!profile || !prefs.folder || !input.prompt.trim() || !['plan', 'act'].includes(input.mode))
      throw Error('Select a folder and model and enter a prompt.')
    return runtime.request({
      name: 'turn',
      payload: {
        ...input,
        folder: prefs.folder,
        servers: profile.advanced?.textOnly
          ? []
          : activeServers(prefs.servers, prefs.folder).map(registration),
        profile,
        ...credentials(profile),
        approval: prefs.approval,
      },
    })
  },
  abort: () => runtime.request({ name: 'abort' }),
  answer: (payload) => runtime.request({ name: 'answer', payload }),
  approve: (payload) => runtime.request({ name: 'approve', payload }),
}
app.setName('ClineGUI')
// The portable launcher extracts Electron to a temporary path on each run.
// Resolve the persistent profile from the original executable before Chromium starts.
if (portableDir) {
  const profile = join(portableDir, 'ClineGUI-Data')
  try {
    mkdirSync(join(profile, 'Crashpad'), { recursive: true })
    mkdirSync(join(profile, 'logs'), { recursive: true })
    app.setPath('userData', profile)
    app.setPath('sessionData', profile)
    app.setPath('crashDumps', join(profile, 'Crashpad'))
    app.setAppLogsPath(join(profile, 'logs'))
  } catch {
    dialog.showErrorBox(
      'Unable to open the portable profile',
      'Move ClineGUI and its ClineGUI-Data folder to a writable location.\n' + profile,
    )
    app.exit(1)
  }
  // Terminals and other applications launched by Cline must use their own profiles.
  delete process.env.PORTABLE_EXECUTABLE_DIR
  delete process.env.PORTABLE_EXECUTABLE_FILE
  delete process.env.PORTABLE_EXECUTABLE_APP_FILENAME
}
app
  .whenReady()
  .then(async () => {
    // Windows can launch from a short TEMP path (e.g. RUNNER~1). Chromium
    // expands it, so use the same canonical URL for loading and IPC validation.
    const pageUrl = pathToFileURL(await realpath(join(root, 'index.html'))).href
    await loadSettings()
    window = new BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 880,
      minHeight: 620,
      backgroundColor: '#fafafa',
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
  })
  .catch((e) => {
    dialog.showErrorBox('Unable to start ClineGUI', e.message)
    app.quit()
  })
app.on('window-all-closed', async () => {
  closeTerminal()
  await runtime.shutdown()
  app.quit()
})

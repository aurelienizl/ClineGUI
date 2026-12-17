import { randomUUID } from 'node:crypto'
import { NotebookVault, bundledSSH } from './notebook'
import { blankNotes } from '../shared/task'
import { activeServers } from '../shared/servers'
import { terminalAction, closeTerminal } from './terminal'
import { app, safeStorage, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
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
const vault = new NotebookVault(safeStorage)
const scopeFor = (folder: string, session: string) => JSON.stringify([folder, session])
let window: BrowserWindow
const runtime = createRuntimeClient((event) => {
  if (event.kind === 'notebook')
    event.notes = vault.visible(scopeFor(prefs.folder, event.session), event.notes, prefs.secure)
  if (!window.isDestroyed()) window.webContents.send('activity', event)
})

type Actions = {
  [K in keyof Commands]: (input: Commands[K][0]) => Commands[K][1] | Promise<Commands[K][1]>
}
const actions: Actions = {
  terminal: (input) => terminalAction(window, prefs.folder, input),
  models: listModels,
  preferences: () => prefs,
  save: saveSettings,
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
  write: (input) => saveDocument(prefs.folder, input),
  history: () => (prefs.folder ? runtime.request({ name: 'history', payload: prefs.folder }) : []),
  remove: async (session) => {
    const folder = prefs.folder
    await runtime.request({ name: 'remove', payload: { session, folder } })
    vault.forget(scopeFor(folder, session))
  },
  outputs: (args) => runtime.request({ name: 'outputs', payload: { ...args, folder: prefs.folder } }),
  page: (args) => runtime.request({ name: 'page', payload: { ...args, folder: prefs.folder } }),
  notes: async ({ session, save }) => {
    const folder = prefs.folder,
      scope = scopeFor(folder, session)
    let notes = await runtime.request({ name: 'notes', payload: { folder, session } })
    if (save) {
      const sealed = vault.seal(scope, save, notes, prefs.secure)
      notes = await runtime.request({ name: 'notes', payload: { folder, session, save: sealed } })
      vault.forget(scope, notes)
    }
    return vault.visible(scope, notes, prefs.secure)
  },
  async messages(payload) {
    const result = await runtime.request({ name: 'messages', payload })
    for (const row of result.rows) if (row.role === 'error') row.text = redactSaved(row.text)
    return result
  },
  turn: async (input) => {
    const profile = prefs.profiles.find((p) => p.id === prefs.selected)
    if (!profile || !prefs.folder || !input.prompt.trim() || !['plan', 'act'].includes(input.mode))
      throw Error('Select a folder and model and enter a prompt.')
    const folder = prefs.folder,
      taskId = input.sessionId ?? randomUUID(),
      scope = scopeFor(folder, taskId)
    const servers = profile.advanced.textOnly
      ? []
      : activeServers(prefs.servers, folder).map(registration)
    const bin = join(app.isPackaged ? process.resourcesPath : root, 'defaults', 'bin')
    const server = input.mode === 'act' ? servers.findIndex((s) => bundledSSH(s, bin)) : -1
    const draftNotes = input.sessionId
      ? undefined
      : vault.seal(scope, input.draftNotes ?? blankNotes(), blankNotes(), prefs.secure)
    const sshSecrets =
      server < 0
        ? undefined
        : {
            server,
            values: vault.credentials(
              scope,
              draftNotes ??
                (await runtime.request({ name: 'notes', payload: { folder, session: taskId } })),
              prefs.secure,
            ),
          }
    return runtime.request({
      name: 'turn',
      payload: {
        ...input,
        folder,
        taskId,
        servers,
        draftNotes,
        sshSecrets,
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

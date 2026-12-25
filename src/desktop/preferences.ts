import { writeAtomic } from '../shared/atomic-write.ts'
import { installStarters } from './starters'
import { resolveServer, slot } from './servers'
import type { Server } from '../shared/customization'
import { validateAdvanced } from '../shared/advanced'
import { createWriteQueue } from '../shared/write-queue'
import { app, safeStorage, session } from 'electron'
import { join, resolve } from 'node:path'
import { readFile, rm } from 'node:fs/promises'
import { resolveCredentials, discoverModels, headerId } from './connections'
import { redact } from '../shared/errors'
import { modelFetch } from '../shared/model-fetch'
import { defaultPreferences } from '../shared/profiles'
import type { Commands, Connection, Preferences, SettingsInput } from '../shared/api'

const enqueue = createWriteQueue()
let encrypted: Record<string, string> = {}
const secrets = new Map<string, string>()
const secure = () =>
  safeStorage.isEncryptionAvailable() &&
  (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
const file = () => join(app.getPath('userData'), 'settings.json')
export const prefs = defaultPreferences()

export const redactSaved = (text: string) => redact(text, secrets.values())

export function credentials(profile: Connection, keyDraft?: string) {
  const saved = prefs.profiles.find((p) => p.id === profile.id)
  return resolveCredentials(profile, saved?.url, secrets, keyDraft)
}

export function listModels(input: Connection & { key?: string }) {
  return discoverModels(input.url, credentials(input, input.key), modelFetch)
}

const defaults = () => join(app.isPackaged ? process.resourcesPath : import.meta.dirname, 'defaults')

export async function loadSettings() {
  prefs.secure = secure()
  const root = app.getPath('userData')
  const marker = join(root, 'profile-version')
  const version = app.getVersion()
  const current = await readFile(marker, 'utf8').catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  // Reset on first launch per account. Never derive deletion targets from
  // old settings, workspace paths, or a privileged installer environment.
  if (current !== version) {
    await rm(file(), { force: true })
    await rm(join(root, 'cline'), { recursive: true, force: true })
    await session.defaultSession.clearStorageData()
    await session.defaultSession.clearCache()
    await persist({ servers: await installStarters(defaults(), join(root, 'cline')) })
    // An interrupted setup is retried on the next launch.
    await writeAtomic(marker, version)
    return
  }
  const { values, keys } = JSON.parse(await readFile(file(), 'utf8'))
  encrypted = keys
  for (const name of Object.keys(prefs)) {
    if (name !== 'secure' && Object.hasOwn(values, name)) Object.assign(prefs, { [name]: values[name] })
  }
  function unlock(slot: string) {
    if (prefs.secure && keys[slot]) {
      try {
        secrets.set(slot, safeStorage.decryptString(Buffer.from(keys[slot], 'base64')))
      } catch {
        // A rotated keyring requires re-entry.
      }
    }
    return secrets.has(slot)
  }
  for (const server of prefs.servers) {
    for (const row of server.values) row.saved = unlock(slot(server.id, row.name))
    if (server.values.some((row) => !row.saved)) server.enabled = false
  }
  for (const profile of prefs.profiles) {
    profile.keySet = unlock(profile.id)
    for (const row of profile.headers) row.saved = unlock(headerId(profile.id, row.name))
  }
}
export function saveTheme(theme: Preferences['theme']) {
  if (!['system', 'dark', 'light'].includes(theme)) throw Error('Invalid theme.')
  return enqueue(async () => {
    await persist({ theme })
  })
}
export function saveFolder(folder: string) {
  return enqueue(async () => {
    await persist({ folder })
  })
}

// Each editor replaces only its own slots, preserving unavailable credentials
// for other profiles and servers. Publish changes after the atomic rename.
async function persist(
  patch: Partial<Preferences>,
  removed: string[] = [],
  next = new Map<string, string>(),
) {
  const keys = { ...encrypted }
  for (const key of removed) delete keys[key]
  if (prefs.secure)
    for (const [key, value] of next) keys[key] = safeStorage.encryptString(value).toString('base64')
  const values = { ...prefs, ...patch }
  await writeAtomic(file(), JSON.stringify({ values, keys }))
  encrypted = keys
  for (const key of removed) secrets.delete(key)
  next.forEach((value, key) => secrets.set(key, value))
  return Object.assign(prefs, values)
}
export function saveSettings(input: SettingsInput) {
  return enqueue(() => applySettings(input))
}

export function registration(server: Server) {
  const result = resolveServer(
    server,
    prefs.servers.find((s) => s.id === server.id),
    secrets,
  ).registration
  const { transport } = result
  // Only the installed compiler bridge receives the workspace. Windows stdio
  // must retain the executable directory as cwd, even for paths with spaces.
  if (
    transport.type === 'stdio' &&
    resolve(transport.cwd || '.', transport.command) ===
      join(defaults(), 'bin', process.platform === 'win32' ? 'typst-mcp.exe' : 'typst-mcp')
  ) {
    transport.env = { ...transport.env, CLINEGUI_WORKSPACE: prefs.folder }
  }
  return result
}

export function changeServer(change: Commands['servers'][0]) {
  return enqueue(async () => {
    const id = 'remove' in change ? change.remove : change.id
    const previous = prefs.servers.find((s) => s.id === id)
    if (previous?.workspace && previous.workspace !== prefs.folder)
      throw Error('Open the server workspace first.')
    const removed = previous?.values.map((row) => slot(id, row.name)) ?? []
    const next = new Map<string, string>()
    const servers = prefs.servers.filter((s) => s.id !== id)
    if (!('remove' in change)) {
      const { server } = resolveServer(change, previous, secrets, (key, value) => next.set(key, value))
      if (server.workspace && server.workspace !== prefs.folder)
        throw Error('Open the server workspace first.')
      if (
        servers.some(
          (s) => s.workspace === server.workspace && s.name.toLowerCase() === server.name.toLowerCase(),
        )
      )
        throw Error('An MCP server with that name already exists in this scope.')
      servers.splice(previous ? prefs.servers.indexOf(previous) : servers.length, 0, server)
    }
    return persist({ servers }, removed, next)
  })
}

async function applySettings(input: SettingsInput) {
  if (
    !['ask', 'all', 'read'].includes(input.approval) ||
    !['system', 'dark', 'light'].includes(input.theme)
  )
    throw Error('Invalid settings')
  const next = new Map<string, string>()
  const removed = prefs.profiles.flatMap((p) => [p.id, ...p.headers.map((h) => headerId(p.id, h.name))])
  const ids = new Set(input.profiles.map((profile) => profile.id))
  if (
    ids.size !== input.profiles.length ||
    (ids.size ? !ids.has(input.selected) : input.selected !== '')
  )
    throw Error('Select a valid connection profile.')
  const profiles = input.profiles.map((profile) => {
    const { id, name, url, model, planModel, provider } = profile
    if (provider !== 'openai-native' && provider !== 'openai-compatible')
      throw Error('Select an API format.')
    if (!/^[a-z0-9-]+$/i.test(id) || !name.trim() || !model.trim())
      throw Error('Enter a profile name and model.')
    const { key, headers } = credentials(
      profile,
      Object.hasOwn(input.keys, id) ? input.keys[id] : undefined,
    )
    if (key) next.set(id, key)
    for (const [name, value] of Object.entries(headers)) next.set(headerId(id, name), value)
    return {
      id,
      name: name.trim(),
      provider,
      url,
      model: model.trim(),
      advanced: validateAdvanced(profile.advanced),
      planModel: planModel.trim(),
      keySet: !!key,
      headers: Object.keys(headers).map((name) => ({ name, saved: true })),
    }
  })
  return persist(
    {
      profiles,
      selected: input.selected,
      theme: input.theme,
      approval: input.approval,
    },
    removed,
    next,
  )
}

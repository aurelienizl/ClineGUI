import { validateAdvanced } from '../shared/advanced'
import { createWriteQueue } from './write-queue'
import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { resolveCredentials, discoverModels, headerId } from './connections'
import { redact } from '../shared/errors'
import { defaultPreferences } from '../shared/profiles'
import type { Connection, SettingsInput } from '../shared/api'

const enqueue = createWriteQueue()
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
  return discoverModels(input.url, credentials(input, input.key))
}

export async function loadSettings() {
  const available = secure()
  prefs.secure = available
  try {
    const { values, keys = {} } = JSON.parse(await readFile(file(), 'utf8'))
    Object.assign(prefs, values, { secure: available })
    for (const profile of prefs.profiles) {
      profile.headers ??= []
      profile.advanced ??= { textOnly: false }
      for (const slot of [profile.id, ...profile.headers.map((row) => headerId(profile.id, row.name))]) {
        if (prefs.secure && keys[slot]) {
          try {
            secrets.set(slot, safeStorage.decryptString(Buffer.from(keys[slot], 'base64')))
          } catch {
            /* A rotated keyring requires re-entry. */
          }
        }
      }
      profile.keySet = secrets.has(profile.id)
      for (const row of profile.headers) row.saved = secrets.has(headerId(profile.id, row.name))
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
}
export function saveFolder(folder: string) {
  return enqueue(async () => {
    // Changing folders should not revalidate or drop unavailable keyring entries.
    const existing = await readFile(file(), 'utf8')
      .then((json) => JSON.parse(json))
      .catch((e) => {
        if (e.code !== 'ENOENT') throw e
        return { values: { ...prefs }, keys: {} }
      })
    existing.values.folder = folder
    await persist(existing)
    prefs.folder = folder
  })
}
async function persist(data: unknown) {
  const destination = file()
  const temporary = destination + '.' + process.pid + '.tmp'
  await writeFile(temporary, JSON.stringify(data), { mode: 0o600 })
  await rename(temporary, destination)
}
export function saveSettings(input: SettingsInput) {
  return enqueue(() => applySettings(input))
}

async function applySettings(input: SettingsInput) {
  const folder = prefs.folder
  if (
    !['ask', 'all', 'read'].includes(input.approval) ||
    !['system', 'dark', 'light'].includes(input.theme)
  )
    throw Error('Invalid settings')
  const next = new Map<string, string>()
  const keys: Record<string, string> = {}
  function remember(slot: string, value: string) {
    if (!value) return
    next.set(slot, value)
    if (prefs.secure) keys[slot] = safeStorage.encryptString(value).toString('base64')
  }
  const ids = new Set(input.profiles.map((profile) => profile.id))
  if (
    ids.size !== input.profiles.length ||
    (ids.size ? !ids.has(input.selected) : input.selected !== '')
  )
    throw Error('Select a valid connection profile.')
  const profiles = input.profiles.map((profile) => {
    const { id, name, url, model, planModel } = profile
    if (!/^[a-z0-9-]+$/i.test(id) || !name.trim() || !model.trim())
      throw Error('Enter a profile name and model.')
    const { key, headers } = credentials(
      profile,
      Object.hasOwn(input.keys, id) ? input.keys[id] : undefined,
    )
    remember(id, key)
    for (const [name, value] of Object.entries(headers)) remember(headerId(id, name), value)
    return {
      id,
      name: name.trim(),
      url,
      model: model.trim(),
      advanced: validateAdvanced(profile.advanced),
      planModel: planModel?.trim() ?? '',
      keySet: !!key,
      headers: Object.keys(headers).map((name) => ({ name, saved: true })),
    }
  })
  const values = {
    checkpoints: !!input.checkpoints,
    profiles,
    selected: input.selected,
    theme: input.theme,
    approval: input.approval,
    folder,
  }
  await persist({ values, keys })
  secrets.clear()
  next.forEach((value, id) => secrets.set(id, value))
  return Object.assign(prefs, values)
}

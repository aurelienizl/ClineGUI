export type Fact = { key: string; value: string }
export type Password = { host: string; port: number; value: string; saved?: boolean }
export type Notes = {
  instructions: string
  entries: Fact[]
  passwords: Password[]
  revision: number
  privateNote?: string
}
export const blankNotes = (): Notes => ({ instructions: '', entries: [], passwords: [], revision: 0 })
export const normalizeKey = (key: string) => key.trim().toLowerCase()
export function validateNotes(notes: Notes) {
  if (
    typeof notes.instructions !== 'string' ||
    notes.instructions.length > instructionLimit ||
    !Array.isArray(notes.entries) ||
    !Array.isArray(notes.passwords) ||
    !Number.isSafeInteger(notes.revision) ||
    notes.revision < 0 ||
    (notes.privateNote !== undefined &&
      (typeof notes.privateNote !== 'string' || notes.privateNote.length > noteLimit))
  )
    throw Error('Invalid notebook.')
  const names = new Set<string>()
  let length = 0
  for (const entry of notes.entries) {
    if (
      typeof entry.key !== 'string' ||
      !entry.key.trim() ||
      entry.key.length > 120 ||
      /[\r\n]/.test(entry.key) ||
      typeof entry.value !== 'string' ||
      !entry.value.trim()
    )
      throw Error('Each entry needs a key and a value.')
    const key = normalizeKey(entry.key)
    if (names.has(key)) throw Error('Each key must be unique.')
    names.add(key)
    length += entry.value.length
  }
  if (length > noteLimit || notes.entries.length > 200)
    throw Error('Use up to 200 entries and 32,000 characters in total.')
  const targets = new Set<string>()
  for (const { host, port, value } of notes.passwords) {
    if (
      typeof host !== 'string' ||
      !/^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)[a-zA-Z0-9_:][a-zA-Z0-9_.:-]*$/.test(host) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      typeof value !== 'string'
    )
      throw Error('Enter an SSH target as user@host and a valid port.')
    const name = host + '/' + port
    if (targets.has(name)) throw Error('Each SSH destination must be unique.')
    targets.add(name)
  }
}
export const instructionLimit = 8000
export const noteLimit = 32000

export type Output = {
  id: string
  label: string
  started: number
  bytes: number
  state: 'running' | 'completed' | 'failed' | 'stopped' | 'interrupted'
  ended?: number
  code?: number
  warning?: string
}
export type Page = { text: string; start: number; next: number; total: number }
export type TaskCommands = {
  notes: [{ session: string; save?: Notes }, Notes]
  outputs: [{ session: string; stop?: string; remove?: string }, Output[]]
  page: [{ session: string; id: string; offset?: number }, Page]
}

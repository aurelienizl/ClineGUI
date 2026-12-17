export type Variable = { name: string; value: string }
export type SSHLogin = { host: string; port: number }
export type Secret = Variable & { ssh?: SSHLogin; saved?: boolean }
export type Notes = {
  instructions: string
  markdown: string
  variables: Variable[]
  secrets: Secret[]
  revision: number
  privateNote?: string
}
export const instructionLimit = 8000
export const noteLimit = 64000
export const blankNotes = (): Notes => ({
  instructions: '',
  markdown: '',
  variables: [],
  secrets: [],
  revision: 0,
})
export const namePattern = /^[A-Z_][A-Z_0-9]{0,63}$/
export function validateNotes(notes: Notes) {
  if (
    typeof notes.instructions !== 'string' ||
    notes.instructions.length > instructionLimit ||
    typeof notes.markdown !== 'string' ||
    !Array.isArray(notes.variables) ||
    !Array.isArray(notes.secrets) ||
    !Number.isSafeInteger(notes.revision) ||
    notes.revision < 0 ||
    (notes.privateNote !== undefined &&
      (typeof notes.privateNote !== 'string' || notes.privateNote.length > noteLimit))
  )
    throw Error('Invalid task memory.')
  if (notes.markdown.length > noteLimit) throw Error('Shorten the notebook to 64,000 characters.')
  const names = new Set<string>()
  for (const { name, value } of [...notes.variables, ...notes.secrets]) {
    if (typeof name !== 'string' || !namePattern.test(name))
      throw Error(
        'Use up to 64 uppercase letters, digits and underscores. Start with a letter or underscore.',
      )
    if (names.has(name)) throw Error('Variables and secrets must have unique names.')
    names.add(name)
    if (typeof value !== 'string') throw Error('Enter a text value.')
  }
  if (names.size > 200 || notes.variables.reduce((n, row) => n + row.value.length, 0) > 32000)
    throw Error('Use up to 200 names and 32,000 characters of variable values.')
  for (const { ssh } of notes.secrets) {
    if (
      ssh !== undefined &&
      (!ssh ||
        typeof ssh.host !== 'string' ||
        !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9_:][a-zA-Z0-9_.:-]*$/.test(ssh.host) ||
        !Number.isInteger(ssh.port) ||
        ssh.port < 1 ||
        ssh.port > 65535)
    )
      throw Error('Enter an SSH destination as user@host and a valid port.')
  }
}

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

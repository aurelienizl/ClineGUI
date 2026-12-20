export type Variable = { name: string; value: string }
export type Notes = {
  instructions: string
  markdown: string
  variables: Variable[]
  revision: number
}
export const instructionLimit = 8000
export const noteLimit = 64000
export const blankNotes = (): Notes => ({
  instructions: '',
  markdown: '',
  variables: [],
  revision: 0,
})
export const namePattern = /^[A-Z_][A-Z_0-9]{0,63}$/
export function validateNotes(notes: Notes): Notes {
  if (
    typeof notes.instructions !== 'string' ||
    notes.instructions.length > instructionLimit ||
    typeof notes.markdown !== 'string' ||
    !Array.isArray(notes.variables) ||
    !Number.isSafeInteger(notes.revision) ||
    notes.revision < 0
  )
    throw Error('Invalid task memory.')
  if (notes.markdown.length > noteLimit) throw Error('Shorten the notebook to 64,000 characters.')
  const names = new Set<string>()
  for (const { name, value } of notes.variables) {
    if (typeof name !== 'string' || !namePattern.test(name))
      throw Error(
        'Use up to 64 uppercase letters, digits and underscores. Start with a letter or underscore.',
      )
    if (names.has(name)) throw Error('Variable names must be unique.')
    names.add(name)
    if (typeof value !== 'string') throw Error('Enter a text value.')
  }
  if (names.size > 200 || notes.variables.reduce((n, row) => n + row.value.length, 0) > 32000)
    throw Error('Use up to 200 names and 32,000 characters of variable values.')
  // Keep only supported fields when loading or saving task memory.
  return {
    instructions: notes.instructions,
    markdown: notes.markdown,
    variables: notes.variables.map(({ name, value }) => ({ name, value })),
    revision: notes.revision,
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
export const pageSize = 8192
export type Page = { text: string; start: number; next: number; total: number }
export type NotebookVersion = {
  revision: number
  changedAt: number
  changedBy: 'you' | 'Cline'
  markdown: string
}
export type TaskCommands = {
  notebookHistory: [{ session: string }, NotebookVersion[]]
  notes: [{ session: string; save?: Notes }, Notes]
  outputs: [{ session: string; stop?: string; remove?: string }, Output[]]
  page: [{ session: string; id: string; offset?: number; length?: number }, Page]
}

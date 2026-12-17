export type Notes = { instructions: string; notebook: string; share: boolean }
export const blankNotes = (): Notes => ({ instructions: '', notebook: '', share: false })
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

import type { Server, McpTool, InstructionAction, Library } from './customization'
import type { Advanced } from './advanced'
export type Header = { name: string; saved: boolean; value?: string }
export type Connection = { id: string; url: string; headers: Header[] }
export type Profile = Connection & {
  provider: 'openai-native' | 'openai-compatible'
  name: string
  model: string
  planModel: string
  advanced: Advanced
  keySet: boolean
}
export type Preferences = {
  servers: Server[]
  profiles: Profile[]
  selected: string
  folder: string
  theme: 'system' | 'light' | 'dark'
  approval: 'ask' | 'read' | 'all'
  secure: boolean
}
export type Task = { id: string; title: string; folder: string; date: string }
export type ChatError = {
  role: 'error'
  text: string
  label: string
  state?: 'retrying' | 'recovered' | 'stopped' | 'failed'
  retry?: 'continue' | 'resend'
}
export type Metrics = {
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokenCount?: number
  cost?: number
}
export type Usage = { latest?: Metrics; totals: Metrics; compactedAt?: string }
export type Message = { agent?: import('./agents').AgentRun; notebookChange?: boolean } & (
  | ChatError
  | {
      role: 'user' | 'assistant' | 'tool' | 'result' | 'reasoning' | 'question' | 'notice'
      text: string
      label?: string
      sourceIndex?: number
      toolId?: string
      durationMs?: number
      progress?: string
    }
)
export type Turn = {
  draftNotes?: import('./task').Notes
  prompt: string
  sessionId?: string
  mode: 'act' | 'plan'
  edit?: { sourceIndex: number; before: string }
}
export type Approval = { kind: 'ask'; source?: string; id: string; name: string; input: string }
export type Question = { kind: 'question'; id: string; question: string; options: string[] }
export type Interaction = Approval | Question
export type EventData =
  | import('./agents').AgentUpdate
  | { kind: 'withdraw'; id: string }
  | { kind: 'notebook'; session: string; notes: import('./task').Notes }
  | { kind: 'jobs'; session: string; count: number }
  | { kind: 'retry'; text: string; attempt: number; maxRetries: number }
  | { kind: 'append'; message: Message; completed?: string; durationMs?: number }
  | { kind: 'delta'; text: string }
  | { kind: 'session'; id: string; sourceIndex: number; retainedUsage?: Usage }
  | { kind: 'usage'; metrics: Metrics }
  | { kind: 'progress'; id: string; text: string }
  | { kind: 'compaction'; phase: string; text: string }
  | Interaction
export type Entry = { path: string; directory: boolean }
export type SettingsInput = Omit<Preferences, 'folder' | 'secure' | 'servers'> & {
  keys: Record<string, string>
}
export type Commands = import('./task').TaskCommands & {
  terminal: [
    (
      | { action: 'open' | 'resize'; cols: number; rows: number }
      | { action: 'write'; data: string }
      | { action: 'close' }
    ),
    void,
  ]
  models: [Connection & { key?: string }, string[] | { error: string; delay?: number }]
  checkUpdate: [boolean, string]
  openUpdate: [void, void]
  preferences: [void, Preferences]
  save: [SettingsInput, Preferences]
  theme: [Preferences['theme'], void]
  servers: [Server | { remove: string }, Preferences]
  inspect: [Server, McpTool[]]
  instructions: [InstructionAction, Library]
  choose: [void, string]
  list: [string, Entry[]]
  read: [string, string]
  preview: [string, Uint8Array<ArrayBuffer>]
  citation: [string, import('./citation').Citation | null]
  write: [{ path: string; before: string; after: string }, void]
  history: [void, Task[]]
  remove: [string, void]
  messages: [string, { rows: Message[]; usage: Usage }]
  turn: [Turn, void]
  stopAgent: [string, void]
  abort: [void, void]
  answer: [{ id: string; answer: string }, void]
  approve: [{ id: string; approved: boolean }, void]
}
export type Call = <K extends keyof Commands>(
  name: K,
  payload: Commands[K][0],
) => Promise<Commands[K][1]>
export interface Bridge {
  output: (handler: (text: string | null) => void) => () => void
  call: Call
  listen: (handler: (event: EventData) => void) => () => void
}
declare global {
  interface Window {
    desktop: Bridge
  }
}

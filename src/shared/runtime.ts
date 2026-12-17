import type { McpServerRegistration } from '@cline/sdk'
import type { Commands, EventData, Preferences, Profile, Turn } from './api'

export type RuntimeServer = McpServerRegistration

// Private to the main and utility processes. Never expose a resolved turn to preload.
export type RuntimeTurn = Turn & {
  taskId: string
  sshSecrets?: { server: number; values: import('./task').Password[] }
  servers: RuntimeServer[]
  folder: string
  profile: Profile
  key: string
  headers: Record<string, string>
  approval: Preferences['approval']
}

type Inputs = {
  [K in keyof import('./task').TaskCommands]: Commands[K][0] & { folder: string }
} & {
  changedServer: string
  inspect: RuntimeServer
  instructions: { folder: string; request: Commands['instructions'][0] }
  history: string
  messages: string
  remove: { session: string; folder: string }
  answer: Commands['answer'][0]
  approve: Commands['approve'][0]
  turn: RuntimeTurn
  abort: void
  shutdown: void
}
export type Work = {
  [K in keyof Inputs]: Inputs[K] extends void ? { name: K } : { name: K; payload: Inputs[K] }
}[keyof Inputs]
export type WorkResult<K extends keyof Inputs> = K extends keyof Commands ? Commands[K][1] : void
export type RuntimeRequest = { id: number; work: Work }

export type RuntimeResponse =
  { event: EventData } | { id: number; value: WorkResult<Work['name']> } | { id: number; error: string }

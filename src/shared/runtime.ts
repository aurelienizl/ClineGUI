import type { McpServerRegistration } from '@cline/sdk'
import type { Checkpoint, Commands, EventData, Preferences, Profile, Turn } from './api'

// Private to the main and utility processes. Never expose a resolved turn to preload.
export type RuntimeTurn = Turn & {
  servers: McpServerRegistration[]
  folder: string
  profile: Profile
  key: string
  headers: Record<string, string>
  approval: Preferences['approval']
  checkpoints: boolean
}

type Inputs = {
  inspect: McpServerRegistration
  instructions: { folder: string; request: Commands['instructions'][0] }
  compare: Checkpoint & { cwd: string }
  restore: Commands['restore'][0] & { cwd: string }
  preview: Commands['preview'][0]
  history: string
  messages: string
  remove: string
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

import type { McpServerRegistration } from '@cline/sdk'
import type { Commands, EventData, Preferences, Profile, Turn } from './api'

import type { Builtin } from './servers'

export type RuntimeServer =
  | McpServerRegistration
  | {
      name: string
      builtin: Builtin
      timeoutSeconds?: number
    }

// Private to the main and utility processes. Never expose a resolved turn to preload.
export type RuntimeTurn = Turn & {
  servers: RuntimeServer[]
  folder: string
  profile: Profile
  key: string
  headers: Record<string, string>
  approval: Preferences['approval']
}

type Inputs = {
  inspect: RuntimeServer
  instructions: { folder: string; request: Commands['instructions'][0] }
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

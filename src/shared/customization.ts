import type { Header } from './api'

export type Server = {
  workspace?: string
  id: string
  name: string
  enabled: boolean
  type: 'builtin' | 'stdio' | 'streamableHttp' | 'sse'
  target: string
  args: string[]
  cwd: string
  values: Header[]
  timeout?: number
}
export type McpTool = { name: string; description?: string; readOnly: boolean }
export type InstructionKind = 'rule' | 'skill' | 'workflow'
export type Scope = 'workspace' | 'global'
export type Instruction = {
  kind: InstructionKind
  scope: Scope
  path: string
  name: string
  description?: string
  enabled: boolean
  managed: boolean
  command?: string
}
export type InstructionAction =
  | { action: 'list' }
  | { action: 'read'; path: string }
  | { action: 'create'; kind: InstructionKind; scope: Scope; name: string; content: string }
  | { action: 'save'; scope?: Scope; path: string; before: string; content: string }
  | { action: 'delete'; path: string; before: string }
  | { action: 'toggle'; path: string; enabled: boolean; before: string }
export type Library = { items: Instruction[]; content?: string; path?: string }

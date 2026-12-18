import type { AgentHooks } from '@cline/sdk'
import { sshCredential } from './ssh.ts'
import type { Notes } from '../shared/task'
import type { TaskStore } from './task-store'

const placeholder = /\{\{([A-Z_][A-Z_0-9]*)\}\}/g

// Single pass over values only. Keep credential references opaque through approval.
export function expandInput(input: unknown, notes: Notes, ssh = false) {
  const variables = new Map(notes.variables.map(({ name, value }) => [name, value]))
  let remaining = 1024 * 1024
  function expand(value: unknown, depth: number): unknown {
    if (depth > 32) throw Error('Tool arguments are too deeply nested.')
    if (Array.isArray(value)) return value.map((item) => expand(item, depth + 1))
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => {
          if (ssh && depth === 0 && key === 'password') return [key, item]
          return [key, expand(item, depth + 1)]
        }),
      )
    if (typeof value !== 'string') return value
    return value.replace(placeholder, (_, name: string) => {
      const replacement = variables.get(name)
      if (replacement === undefined) {
        if (notes.secrets.some((row) => row.name === name))
          throw Error('Use ' + name + ' only in a compatible credential field.')
        throw Error('Unknown task variable ' + name + '. Check variables_read.')
      }
      remaining -= Buffer.byteLength(replacement)
      if (remaining < 0) throw Error('Task variable substitutions exceed 1 MiB.')
      return replacement
    })
  }
  const result = expand(input, 0)
  if (ssh && result && typeof result === 'object')
    sshCredential(result as Record<string, unknown>, notes.secrets)
  return result
}

export function expansionHook(store: TaskStore, mcp: string[], ssh: Set<string>): AgentHooks {
  const supported = new Set(['run_commands', 'job_start', ...mcp])
  return {
    async beforeTool({ tool, input }) {
      if (!supported.has(tool.name)) return
      const login = ssh.has(tool.name)
      if (!login && !JSON.stringify(input)?.includes('{{')) return
      try {
        return { input: expandInput(input, await store.notes(), login) }
      } catch (e) {
        return {
          skip: true,
          reason: e instanceof Error ? e.message : 'Could not resolve task variables.',
        }
      }
    },
  }
}

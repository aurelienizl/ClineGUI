import { createTool } from '@cline/sdk'
import { normalizeKey, type Notes } from '../shared/task.ts'
import type { TaskStore } from './task-store'

export function notebookTools(
  store: TaskStore,
  current: Notes,
  act: boolean,
  notify: (notes: Notes) => void,
) {
  const read = createTool({
    name: 'notebook_read',
    description:
      'Search the shared task notebook by key, value or SSH destination, case insensitive. Omit query to list all. SSH passwords are never returned.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    },
    executionMode: 'sequential',
    execute: async (input: unknown) => {
      const query = normalizeKey((input as { query?: string }).query ?? '')
      current = await store.notes()
      return {
        output: {
          entries: current.entries
            .filter(({ key, value }) => [key, value].some((text) => normalizeKey(text).includes(query)))
            .map(({ key, value }) => ({ key, value })),
          sshTargets: current.passwords
            .map(({ host, port }) => ({ host, port }))
            .filter(({ host, port }) => normalizeKey(host + ':' + port).includes(query)),
        },
      }
    },
  })
  if (!act) return [read]
  const write = createTool({
    name: 'notebook_write',
    description:
      'Set or replace a shared task fact by key. Delete only when requested. Use notebook_read after a conflict. Never enter passwords, tokens or other secrets.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['set', 'delete'] },
        key: { type: 'string' },
        value: { type: 'string' },
      },
      required: ['key', 'action'],
      additionalProperties: false,
    },
    executionMode: 'sequential',
    retryable: false,
    execute: async (input: unknown) => {
      const { action, key, value } = input as { action: string; key: string; value?: string }
      const entries = current.entries.slice()
      const index = entries.findIndex((entry) => normalizeKey(entry.key) === normalizeKey(key))
      if (action === 'set' && typeof value === 'string')
        entries[index < 0 ? entries.length : index] = { key, value }
      else if (action === 'delete' && index >= 0) entries.splice(index, 1)
      else
        return { isError: true, output: 'Provide a key and value to set or an existing key to delete.' }
      try {
        current = await store.notes({ ...current, entries })
      } catch (error) {
        return {
          isError: true,
          output: error instanceof Error ? error.message : 'Notebook update failed.',
        }
      }
      notify(current)
      return { output: { action, key, revision: current.revision } }
    },
  })
  return [read, write]
}

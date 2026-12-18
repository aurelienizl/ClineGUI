import { createTool } from '@cline/sdk'
import { type Notes } from '../shared/task.ts'
import type { TaskStore } from './task-store.ts'

const failure = (output: string) => ({ isError: true, output })
const schema = (...fields: string[]) => ({
  type: 'object',
  properties: Object.fromEntries(fields.map((field) => [field, { type: 'string' }])),
  required: fields,
  additionalProperties: false,
})

export function notebookTools(
  store: TaskStore,
  current: Notes,
  act: boolean,
  notify: (notes: Notes) => void,
) {
  const read = createTool({
    name: 'notebook_read',
    description: 'Read the shared Markdown notebook for this task.',
    inputSchema: schema(),
    executionMode: 'sequential',
    execute: async () => {
      current = await store.notes()
      return { output: { markdown: current.markdown } }
    },
  })
  const list = createTool({
    name: 'variables_read',
    description:
      'Read current task variable names and plain-text values before reusing or changing them.',
    inputSchema: schema(),
    executionMode: 'sequential',
    execute: async () => {
      current = await store.notes()
      return { output: { variables: current.variables } }
    },
  })
  if (!act) return [read, list]

  // Use the last observed revision. A stale tool must re-read before attempting another write.
  async function save(change: Pick<Notes, 'markdown'> | Pick<Notes, 'variables'>) {
    try {
      current = await store.notes({ ...current, ...change })
    } catch (e) {
      return failure(e instanceof Error ? e.message : 'Could not save task memory.')
    }
    notify(current)
    return { output: { saved: true, revision: current.revision } }
  }
  const write = { executionMode: 'sequential', retryable: false } as const
  const append = createTool({
    ...write,
    name: 'notebook_append',
    description:
      'Append Markdown findings or decisions to the shared task notebook. Never include secrets.',
    inputSchema: schema('text'),
    execute: async (input: unknown) => {
      const { text } = input as { text: string }
      if (typeof text !== 'string' || !text.trim()) return failure('Provide Markdown text.')
      return save({ markdown: [current.markdown, text].filter(Boolean).join('\n\n') })
    },
  })
  const edit = createTool({
    ...write,
    name: 'notebook_edit',
    description:
      'Replace one exact, unique Markdown excerpt. Use an empty replacement to delete. Read first if unsure.',
    inputSchema: schema('before', 'after'),
    execute: async (input: unknown) => {
      const { before, after } = input as { before: string; after: string }
      const text = current.markdown
      if (
        typeof before !== 'string' ||
        !before ||
        typeof after !== 'string' ||
        !text.includes(before) ||
        text.indexOf(before) !== text.lastIndexOf(before)
      )
        return failure('Provide a unique, nonempty excerpt from notebook_read.')
      return save({ markdown: text.replace(before, () => after) })
    },
  })
  function variableTool(remove: boolean) {
    return createTool({
      ...write,
      name: remove ? 'variable_delete' : 'variable_set',
      description: remove
        ? 'Delete a task variable by name.'
        : 'Save a confirmed, reusable task value under an uppercase name such as HOST. Values are plain text. Never store credentials.',
      inputSchema: remove ? schema('name') : schema('name', 'value'),
      execute: async (input: unknown) => {
        const { name, value } = input as { name: string; value: string }
        const variables = current.variables.slice()
        const index = variables.findIndex((row) => row.name === name)
        if (remove) {
          if (index < 0) return failure('Unknown task variable.')
          variables.splice(index, 1)
        } else variables[index < 0 ? variables.length : index] = { name, value }
        return save({ variables })
      },
    })
  }
  return [read, list, append, edit, variableTool(false), variableTool(true)]
}

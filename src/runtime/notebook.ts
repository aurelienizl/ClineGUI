import { sectionRange, sectionTitle, writeSection } from '../shared/notebook.ts'
import { createTool, type AgentHooks } from '@cline/sdk'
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
  // A read of one section or the variables must not authorize replacement of unseen prose.
  let seen = current.markdown.length <= 4000 ? current.markdown : undefined
  const readSections = new Set<string>()
  function refresh(next: Notes) {
    if (next.markdown !== current.markdown) readSections.clear()
    current = next
  }
  const read = createTool({
    name: 'notebook_read',
    description:
      'Recall the shared task notebook. Omit section or leave it blank for all Markdown. Pass a heading title for its body.',
    inputSchema: { ...schema('section'), required: [] },
    executionMode: 'sequential',
    execute: async (input: unknown) => {
      try {
        const section = sectionTitle((input as { section?: string }).section)
        refresh(await store.notes())
        if (section === undefined) {
          if (current.markdown.length <= 10000) seen = current.markdown
          return { output: { markdown: current.markdown } }
        }
        const range = sectionRange(current.markdown, section)
        if (!range)
          return failure(
            'Heading not found. Read the notebook without a section to see the available headings.',
          )
        readSections.add(range.title)
        return {
          output: {
            section: range.title,
            markdown: current.markdown.slice(range.body, range.end).trim(),
          },
        }
      } catch (e) {
        return failure((e as Error).message)
      }
    },
  })
  const list = createTool({
    name: 'variables_read',
    description:
      'Read current task variable names and plain-text values before reusing or changing them.',
    inputSchema: schema(),
    executionMode: 'sequential',
    execute: async () => {
      refresh(await store.notes())
      return { output: { variables: current.variables } }
    },
  })
  if (!act) return [read, list]

  // Use the last observed revision. A stale tool must re-read before attempting another write.
  async function save(change: Pick<Notes, 'markdown'> | Pick<Notes, 'variables'>) {
    try {
      const hadFullContext = seen === current.markdown
      current = await store.notes({ ...current, ...change }, 'Cline')
      if (hadFullContext) seen = current.markdown
    } catch (e) {
      return failure(e instanceof Error ? e.message : 'Could not save task memory.')
    }
    notify(current)
    return { output: { saved: true, revision: current.revision } }
  }
  const write = { executionMode: 'sequential', retryable: false } as const
  function sectionTool(append: boolean) {
    return createTool({
      ...write,
      name: append ? 'notebook_append' : 'notebook_update',
      description: append
        ? 'Append a durable finding with evidence. Omit section or leave it blank for free-form Markdown with headings. To add to one section, pass its title and body text. Never store credentials.'
        : 'Create or replace one section up to the next heading. Pass a title in section and Markdown in text. Extra headings become bold labels. Read the section first if incomplete. Preserve user notes.',
      inputSchema: { ...schema('section', 'text'), required: append ? ['text'] : ['section', 'text'] },
      execute: async (input: unknown) => {
        try {
          const { text, section: title } = input as { text: string; section?: string }
          const section = sectionTitle(title)
          if (!append && section !== undefined && seen !== current.markdown) {
            const range = sectionRange(current.markdown, section)
            if (range && !readSections.has(range.title))
              return failure(
                'Read this section with notebook_read before replacing it. The preview may be incomplete.',
              )
          }
          const markdown = writeSection(current.markdown, section, text, append)
          if (markdown === current.markdown) return { output: { unchanged: true } }
          return save({ markdown })
        } catch (e) {
          return failure((e as Error).message)
        }
      },
    })
  }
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
  return [read, list, sectionTool(true), sectionTool(false), variableTool(false), variableTool(true)]
}

// Piggyback on an existing tool round trip. Never run another model request
// solely to write notes or attach the same reminder to every parallel report.
export function memoryHooks(base: AgentHooks): AgentHooks {
  let actions = 0
  let remindedAt = -1
  return {
    ...base,
    async afterTool(event) {
      const response = await base.afterTool?.(event)
      const { tool, result, snapshot } = event
      if (result.isError || tool.name === 'sleep' || tool.name === 'ask_question') return response
      if (tool.name.startsWith('notebook_')) {
        actions = 0
        return response
      }
      if (++actions < 5 && tool.name !== 'spawn_agent') return response
      if (remindedAt === snapshot.iteration) return response
      actions = 0
      remindedAt = snapshot.iteration
      return {
        ...response,
        appendContext:
          'Before moving on, reconcile the evidence from this work. If it changes the task state, update the shared notebook with the verified finding, decision or next step. Skip duplicates and routine activity.',
      }
    },
  }
}

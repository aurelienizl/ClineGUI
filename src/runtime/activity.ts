import { finishAgent, type AgentRun } from '../shared/agents.ts'
import { requestFailure } from '../shared/errors.ts'
import type { AgentEvent, ClineCore } from '@cline/sdk'
import { projectSessionMessagesForDisplay, projectSessionCompactionState } from '@cline/sdk'
import { promptText } from './conversation.ts'
import { recordUsage } from '../shared/usage.ts'
import type { EventData, Message, Usage } from '../shared/api'

export function display(value: unknown) {
  return typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '')
}

// Keep image bytes out of the chat transcript and saved text previews.
export function resultText(name: string | undefined, output: unknown, images: unknown[] = []) {
  if (name !== 'read_files' || !Array.isArray(output)) return display(output)
  return JSON.stringify(
    output,
    (_, value) => {
      if (value?.type !== 'image' || typeof value.data !== 'string') return value
      images.push(value)
      return '[image]'
    },
    2,
  )
}

export function toolLabel(name: string) {
  return name === 'spawn_agent' ? 'Subagent' : name
}

export function toolInput(name: string | undefined, input: unknown) {
  if (
    name === 'spawn_agent' &&
    input &&
    typeof input === 'object' &&
    'task' in input &&
    'systemPrompt' in input
  )
    return display(input.task) + '\n\n' + display(input.systemPrompt)
  if (
    name === 'run_commands' &&
    input &&
    typeof input === 'object' &&
    'commands' in input &&
    Array.isArray(input.commands) &&
    Object.keys(input).length === 1
  )
    return input.commands.join('\n')
  return display(input)
}

function toolMessage(name: string, input: unknown, id?: string): Message {
  const message: Message = {
    role: 'tool',
    toolId: id,
    label: toolLabel(name),
    text: toolInput(name, input),
  }
  if (name === 'spawn_agent' && id) {
    const { task, systemPrompt } = (input ?? {}) as { task?: string; systemPrompt?: string }
    message.agent = {
      id,
      task: display(task) || 'Delegated task',
      instructions: display(systemPrompt),
      status: 'Starting',
      steps: [],
    }
  }
  return message
}

export function result(name: string | undefined, output: unknown, error?: string): Message {
  if (name === 'spawn_agent') {
    if (error) return { role: 'error', label: 'Subagent stopped', text: error }
    let report = output
    if (typeof report === 'string') {
      try {
        report = JSON.parse(report)
      } catch {
        /* A rejected call may have only a plain-text reason. */
      }
    }
    if (report && typeof report === 'object' && 'text' in report) {
      const { text, iterations, usage, finishReason } = report as {
        text: unknown
        iterations?: number
        usage?: { inputTokens: number; outputTokens: number }
        finishReason?: string
      }
      const failed =
        finishReason &&
        ['error', 'max_iterations', 'mistake_limit', 'aborted', 'cancelled'].includes(finishReason)
      const tokens = usage && usage.inputTokens + usage.outputTokens
      const label = [
        failed ? 'Subagent stopped · ' + finishReason : 'Subagent result',
        iterations && iterations + (iterations === 1 ? ' step' : ' steps'),
        tokens && tokens.toLocaleString() + ' tokens total',
      ]
        .filter(Boolean)
        .join(' · ')
      return {
        role: failed ? 'error' : 'result',
        label,
        text: display(text) || 'No report returned.',
      }
    }
    return { role: 'result', label: 'Subagent result', text: display(output) }
  }
  if (error) return { role: 'error', label: 'Tool error', text: error }
  if (name === 'notebook_append' || name === 'notebook_update') {
    try {
      const raw = typeof output === 'string' ? JSON.parse(output) : output
      if (raw?.isError)
        return { role: 'error', label: 'Notebook change failed', text: display(raw.output) }
      const value = raw?.output ?? raw
      if (value?.saved)
        return {
          role: 'result',
          label: 'Notebook updated',
          text: 'Revision ' + value.revision,
          notebookChange: true,
        }
    } catch {
      /* Fall back to the original tool output. */
    }
  }
  if (name === 'ask_question') return { role: 'user', text: display(output) }
  if (
    name === 'run_commands' &&
    Array.isArray(output) &&
    output.length &&
    output.every((r) => typeof r?.result === 'string')
  ) {
    const text = output.map((r) => r.result).join('\n')
    if (output.some((r) => r.success === false))
      return { role: 'error', label: 'Command failed', text: display(output) }
    return { role: 'result', label: 'Command output', text: text || 'Command completed without output.' }
  }
  return { role: 'result', label: 'Result', text: resultText(name, output) }
}

// SDK 0.2.2 emits one content_start per text/reasoning delta. Only combine
// adjacent fragments of the same kind. A tool event must always start a new row.
export function createActivityStream(send: (event: EventData) => void) {
  let streaming: 'text' | 'reasoning' | undefined
  let buffered = ''
  const progress = new Map<string, string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (buffered) send({ kind: 'delta', text: buffered })
    buffered = ''
    for (const [id, text] of progress) send({ kind: 'progress', id, text })
    progress.clear()
  }

  function emit(event: EventData) {
    flush()
    if (event.kind === 'append') streaming = undefined
    send(event)
  }

  function accept(event: AgentEvent) {
    // Terminal errors are reported once by core.send, with the HTTP status.
    if (event.type === 'error' && event.recoverable) {
      emit({ kind: 'append', message: { role: 'error', label: 'Cline', text: event.error.message } })
    }
    if (event.type === 'notice') {
      const meta = event.metadata
      if (event.reason === 'compaction_budget_emergency') {
        emit({
          kind: 'append',
          message: {
            role: 'notice',
            label: 'Context adjusted',
            text: 'Cline reduced the conversation further to fit the model.',
          },
        })
      } else if (event.reason === 'auto_compaction' || event.reason === 'manual_compaction') {
        const phase = String(meta?.phase ?? 'adjusted')
        const text =
          phase === 'completed' &&
          typeof meta?.tokensBefore === 'number' &&
          typeof meta.tokensAfter === 'number'
            ? meta.tokensBefore.toLocaleString() +
              ' → ' +
              meta.tokensAfter.toLocaleString() +
              ' estimated tokens'
            : phase === 'started'
              ? 'Making room for the next request…'
              : phase === 'skipped'
                ? 'Compaction skipped. Check the available context and summary model settings.'
                : event.message
        emit({ kind: 'compaction', phase, text })
      } else if (
        meta?.kind === 'provider_error_retry' &&
        typeof meta.attempt === 'number' &&
        typeof meta.maxRetries === 'number'
      ) {
        emit({
          kind: 'retry',
          text: String(meta.providerError || 'Model request failed'),
          attempt: meta.attempt,
          maxRetries: meta.maxRetries,
        })
      } else if (
        event.reason === 'invalid_tool_call' ||
        event.reason === 'tool_execution_failed' ||
        event.reason === 'api_error'
      ) {
        emit({ kind: 'append', message: { role: 'error', label: 'Cline', text: event.message } })
      }
      return
    }
    if (event.type === 'usage') {
      const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokenCount, cost } =
        event
      emit({
        kind: 'usage',
        metrics: {
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheWriteTokens,
          reasoningTokenCount,
          cost,
        },
      })
      return
    }
    if (event.type === 'content_update' && event.toolCallId) {
      const { update, toolCallId: id } = event
      const chunk =
        update && typeof update === 'object' && 'chunk' in update
          ? display(update.chunk)
          : display(update)
      if (chunk) {
        progress.set(id, ((progress.get(id) ?? '') + chunk).slice(-32768))
        timer ??= setTimeout(flush, 40)
      }
    }
    if (event.type === 'content_start') {
      const { contentType } = event
      if (contentType === 'tool') {
        if (event.toolName === 'ask_question') return
        emit({
          kind: 'append',
          message: toolMessage(event.toolName ?? 'Tool', event.input, event.toolCallId),
        })
      } else if (contentType === 'text' || contentType === 'reasoning') {
        const text = event.text ?? event.reasoning ?? ''
        if (streaming === contentType) {
          buffered += text
          timer ??= setTimeout(flush, 16)
        } else {
          emit({
            kind: 'append',
            message: { role: contentType === 'text' ? 'assistant' : 'reasoning', text },
          })
          streaming = contentType
        }
      }
    } else if (event.type === 'content_end') {
      if (event.contentType === 'tool') {
        const message = result(event.toolName, event.output, event.error)
        emit({ kind: 'append', message, completed: event.toolCallId, durationMs: event.durationMs })
      } else if (streaming === event.contentType) {
        streaming = undefined
        flush()
      }
    }
  }

  function finish() {
    flush()
    streaming = undefined
  }
  return { accept, emit, finish }
}

export async function readConversation(core: ClineCore, id: string, usage?: Usage) {
  const rows: Message[] = []
  const pending = new Map<string, AgentRun>()
  const history = await core.readMessages(id)
  if (usage) {
    const state = await core.readSessionCompactionState(id)
    if (state && projectSessionCompactionState(state, history)) usage.compactedAt = state.updated_at
  }
  for (const { message, sourceIndex } of projectSessionMessagesForDisplay(history)) {
    if (usage && message.metrics) recordUsage(usage, message.metrics)
    const parts =
      typeof message.content === 'string'
        ? [{ type: 'text' as const, text: message.content }]
        : message.content
    for (const part of parts) {
      if (part.type === 'text') {
        if (message.metadata?.displayRole === 'error') {
          rows.push(requestFailure(part.text))
          continue
        }
        if (message.role === 'user' && part.text.startsWith('<hook_context ') && message.metadata)
          continue
        if (message.metadata?.displayRole === 'status') {
          rows.push({ role: 'notice', label: 'Cline', text: part.text })
          continue
        }
        const user = message.role === 'user'
        const prompt = promptText(message)
        if (prompt !== undefined) rows.push({ role: 'user', text: prompt, sourceIndex })
        else rows.push({ role: user ? 'user' : 'assistant', text: part.text })
      } else if (part.type === 'tool_use') {
        if (part.name === 'ask_question')
          rows.push({ role: 'question', text: display(part.input.question) })
        else {
          const entry = toolMessage(part.name, part.input, part.id)
          if (entry.agent) pending.set(part.id, entry.agent)
          rows.push(entry)
        }
      } else if (part.type === 'tool_result') {
        const run = pending.get(part.tool_use_id)
        const entry = result(
          run ? 'spawn_agent' : part.name,
          part.content,
          part.is_error ? display(part.content) : undefined,
        )
        if (run) {
          finishAgent(run, entry)
          pending.delete(part.tool_use_id)
        } else rows.push(entry)
      }
    }
  }
  for (const run of pending.values()) finishAgent(run)
  return rows
}

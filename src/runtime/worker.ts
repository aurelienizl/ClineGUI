import { createTurnServers, inspectServer, serverValues } from './servers'
import { instructions, commandContext } from './instructions'
import { compare, preview, restore } from './checkpoints'
import { ClineCore } from '@cline/sdk'
import { randomUUID } from 'node:crypto'
import type { RuntimeTurn, Work, RuntimeRequest, RuntimeResponse, WorkResult } from '../shared/runtime'
import { createActivityStream, display, readConversation } from './activity'
import type { Usage } from '../shared/api'
import { redact } from '../shared/errors'
import { observeRequests } from './requests'
import { turnConfig } from './turn-config'

const port = process.parentPort
const respond = (message: RuntimeResponse) => port.postMessage(message)
let requests: ReturnType<typeof observeRequests> | undefined
let secrets: string[] = []
const activity = createActivityStream((event) => {
  if (event.kind === 'retry') event.text = redact(event.text, secrets)
  if (event.kind === 'append' && event.message.role === 'error')
    event.message.text = redact(event.message.text, secrets)
  respond({ event })
})
const questions = new Map<string, (answer: string) => void>()
const approvals = new Map<string, (result: { approved: boolean; reason?: string }) => void>()
let operation: 'idle' | 'turn' | 'restore' = 'idle'
let activeSession = ''
let cancelled = false
function rejectAll() {
  for (const resolve of approvals.values()) resolve({ approved: false, reason: 'Task cancelled' })
  approvals.clear()
  for (const resolve of questions.values()) resolve('Task cancelled')
  questions.clear()
}
const core = await ClineCore.create({
  backendMode: 'local',
  clientName: 'ClineGUI',
  automation: false,
  fetch: (input, init) => (requests?.fetch ?? fetch)(input, init),
  logger: {
    debug() {},
    log(_message, meta) {
      // Empty responses and interrupted streams are retried inside the gateway.
      if (
        !requests ||
        cancelled ||
        typeof meta?.attempt !== 'number' ||
        typeof meta.maxAttempts !== 'number'
      )
        return
      if (meta.retryDelayMs === undefined && meta.finishReason === undefined) return
      activity.emit({
        kind: 'retry',
        text: meta.finishReason ? 'Empty model response' : 'Connection interrupted',
        attempt: meta.attempt,
        maxRetries: meta.maxAttempts - 1,
      })
    },
  },
  capabilities: {
    toolExecutors: {
      async askQuestion(question, options) {
        if (cancelled) return 'Task cancelled'
        const id = randomUUID()
        return new Promise<string>((resolve) => {
          questions.set(id, (answer) => {
            if (!cancelled)
              activity.emit({ kind: 'append', message: { role: 'question', text: question } })
            resolve(answer)
          })
          activity.emit({ kind: 'question', id, question, options })
        })
      },
    },
    requestToolApproval(request) {
      if (cancelled) return { approved: false }
      return new Promise((resolve) => {
        const id = randomUUID()
        approvals.set(id, resolve)
        activity.emit({ kind: 'ask', id, name: request.toolName, input: display(request.input) })
      })
    },
  },
})
core.subscribe((event) => {
  if (event.type === 'agent_event' && event.payload.sessionId === activeSession && !cancelled)
    activity.accept(event.payload.event)
})

async function run(input: RuntimeTurn) {
  if (operation === 'restore') throw Error('Wait for the workspace restore to finish.')
  if (operation === 'turn') throw Error('A task is already running.')
  operation = 'turn'
  cancelled = false
  const servers = createTurnServers()
  secrets = [input.key, ...Object.values(input.headers), ...input.servers.flatMap(serverValues)]
  requests = observeRequests(
    (event) => {
      if (!cancelled) activity.emit(event)
    },
    fetch,
    input.profile.advanced?.timeoutSeconds,
  )
  const { mode, sessionId } = input
  try {
    const { config, toolPolicies } = turnConfig(input)

    const extraTools = await servers.tools(input, toolPolicies, (text) => {
      if (!cancelled)
        activity.emit({ kind: 'append', message: { role: 'error', label: 'MCP server', text } })
    })
    if (cancelled) return
    const previous = sessionId ? await core.readMessages(sessionId) : undefined
    config.systemPrompt += await commandContext(input.folder, input.prompt, previous)
    const initialCompactionState = sessionId
      ? await core.readSessionCompactionState(sessionId)
      : undefined
    const started = await core.start({
      config,
      toolPolicies,
      initialMessages: previous,
      initialCompactionState,
      localRuntime: { extraTools },
    })
    activeSession = started.sessionId
    activity.emit({ kind: 'session', id: activeSession })
    if (cancelled) return
    const result = await core.send({ sessionId: activeSession, prompt: input.prompt, mode })
    if (!cancelled && result?.finishReason === 'error')
      throw Error(result.text || 'Model request failed')
    if (!cancelled && result?.finishReason === 'max_iterations')
      throw Error('Cline reached its iteration limit.')
    if (!cancelled && result?.finishReason === 'mistake_limit')
      throw Error('Cline stopped after repeated tool failures.')
  } catch (error) {
    if (!cancelled) {
      const reason = error instanceof Error ? error.message : String(error)
      throw Error(redact(requests.describe(reason), secrets))
    }
  } finally {
    requests = undefined
    secrets = []
    activity.finish()
    rejectAll()
    if (activeSession) await core.stop(activeSession).catch(() => {})
    await servers.dispose().catch(() => {})
    activeSession = ''
    operation = 'idle'
  }
}
async function handle(work: Work): Promise<WorkResult<Work['name']>> {
  switch (work.name) {
    case 'inspect':
      return inspectServer(work.payload)
    case 'instructions':
      return instructions(work.payload.folder, work.payload.request)
    case 'history':
      return (await core.listHistory({ limit: 500 }))
        .filter((t) => t.cwd === work.payload && !t.isSubagent)
        .map((t) => ({
          checkpoints:
            t.metadata?.checkpoint?.history?.flatMap((c) => (c.runCount ? [c.runCount] : [])) ?? [],
          id: t.sessionId,
          title: t.metadata?.title || t.prompt || 'Untitled task',
          date: t.updatedAt,
          folder: t.cwd,
        }))
    case 'compare':
      return compare(core, work.payload)
    case 'preview':
      return preview(work.payload.revision, work.payload.index)
    case 'restore':
      if (operation !== 'idle') throw Error('Wait for the current operation before restoring.')
      operation = 'restore'
      try {
        return await restore(core, work.payload)
      } finally {
        operation = 'idle'
      }
    case 'messages': {
      const usage: Usage = { totals: {} }
      const rows = await readConversation(core, work.payload, usage)
      usage.compactedAt = (await core.readSessionCompactionState(work.payload))?.updated_at
      return { rows, usage }
    }
    case 'remove':
      await core.delete(work.payload)
      return
    case 'turn':
      return run(work.payload)
    case 'answer': {
      const { id, answer } = work.payload
      const resolve = questions.get(id)
      if (!resolve || !answer.trim()) throw Error('Answer this question before continuing.')
      questions.delete(id)
      resolve(answer.trim())
      return
    }
    case 'approve': {
      const { id, approved } = work.payload
      const resolve = approvals.get(id)
      if (!resolve) throw Error('Review expired')
      approvals.delete(id)
      resolve({ approved, reason: approved ? undefined : 'The user rejected this action.' })
      return
    }
    case 'abort':
    case 'shutdown':
      cancelled = true
      rejectAll()
      try {
        if (activeSession) await core.abort(activeSession)
      } finally {
        if (work.name === 'shutdown') await core.dispose()
      }
  }
}
port.on('message', async ({ data }: { data: RuntimeRequest }) => {
  try {
    respond({ id: data.id, value: await handle(data.work) })
  } catch (error) {
    respond({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})

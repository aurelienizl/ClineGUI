import { SessionServers, createTurnServers, inspectServer, serverValues } from './servers'
import { instructions, commandContext } from './instructions'
import { expansionHook } from './expansion'
import { notebookTools } from './notebook'
import { Jobs, taskTools, outputHooks } from './jobs'
import { join, resolve } from 'node:path'
import { TaskStore, taskPrompt, maxBytes } from './task-store'
import { ClineCore, createDefaultExecutors, CommandExitError } from '@cline/sdk'
import { randomUUID } from 'node:crypto'
import type { RuntimeTurn, Work, RuntimeRequest, RuntimeResponse, WorkResult } from '../shared/runtime'
import { createActivityStream, display, readConversation } from './activity'
import type { Usage } from '../shared/api'
import { redact } from '../shared/errors'
import { observeRequests } from './requests'
import { prepareHistory } from './conversation'
import { turnConfig } from './turn-config'
import { sleepTool } from './sleep'

const cache = new SessionServers()
const jobs = new Jobs((session, count) => respond({ event: { kind: 'jobs', session, count } }))
const storeFor = (folder: string, session: string) =>
  new TaskStore(join(process.env.CLINE_DIR!, 'task-data'), folder, session)
let activeStore: TaskStore | undefined
const executors = createDefaultExecutors({ bash: { maxOutputChars: maxBytes } })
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
let running = false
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
      async readFile(request, context) {
        if (!activeStore) throw Error('No active task.')
        return executors.readFile!(
          { ...request, path: resolve(activeStore.folder, request.path) },
          context,
        )
      },
      async bash(command, cwd, context) {
        const store = activeStore
        if (!store) throw Error('No active task.')
        try {
          return await store.capture('run_commands', await executors.bash!(command, cwd, context))
        } catch (error) {
          if (error instanceof CommandExitError)
            throw new CommandExitError(error.exitCode, await store.capture('run_commands', error.output))
          throw error
        }
      },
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
  if (running) throw Error('A task is already running.')
  running = true
  cancelled = false
  const sessionId = input.taskId
  const servers = createTurnServers(cache, sessionId)
  secrets = [
    input.key,
    ...(input.sshSecrets?.values.map((p) => p.value) ?? []),
    ...Object.values(input.headers),
    ...input.servers.flatMap(serverValues),
  ]
  requests = observeRequests(
    (event) => {
      if (!cancelled) activity.emit(event)
    },
    fetch,
    input.profile.advanced.timeoutSeconds,
  )
  const { mode } = input
  try {
    const { config, toolPolicies } = turnConfig(input)
    config.sessionId = sessionId
    const store = storeFor(input.folder, config.sessionId)
    activeStore = store
    const notes = await store.notes(input.sessionId ? undefined : input.draftNotes)
    config.systemPrompt += taskPrompt(notes, config.enableTools, mode === 'act')
    const notify = (value: typeof notes) =>
      activity.emit({ kind: 'notebook', session: sessionId, notes: value })

    const { previous, initialCompactionState, retainedUsage } = await prepareHistory(core, input)
    config.systemPrompt += await commandContext(input.folder, input.prompt, previous)
    const mcpTools = await servers.tools(input, toolPolicies, (text) => {
      if (!cancelled)
        activity.emit({ kind: 'append', message: { role: 'error', label: 'MCP server', text } })
    })
    if (cancelled) return
    const started = await core.start({
      config,
      toolPolicies,
      initialMessages: previous,
      initialCompactionState,
      localRuntime: {
        hooks: {
          ...outputHooks(store),
          ...expansionHook(
            store,
            mcpTools.map((t) => t.name),
            servers.credentialTools,
          ),
        },
        extraTools: config.enableTools
          ? [
              sleepTool,
              ...notebookTools(store, notes, mode === 'act', notify),
              ...taskTools(store, jobs, mode === 'act'),
              ...mcpTools,
            ]
          : [],
      },
    })
    activeSession = started.sessionId
    if (cancelled) return
    activity.emit({ kind: 'session', id: activeSession, sourceIndex: previous.length, retainedUsage })
    if (!input.sessionId) notify(notes)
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
    activeStore = undefined
    requests = undefined
    secrets = []
    activity.finish()
    rejectAll()
    if (activeSession) await core.stop(activeSession).catch(() => {})
    await servers.dispose().catch(() => {})
    activeSession = ''
    running = false
  }
}
async function handle(work: Work): Promise<WorkResult<Work['name']>> {
  switch (work.name) {
    case 'changedServer':
      await cache.close(undefined, work.payload)
      return
    case 'inspect':
      return inspectServer(work.payload)
    case 'instructions':
      return instructions(work.payload.folder, work.payload.request)
    case 'history':
      return (await core.listHistory({ limit: 500 }))
        .filter((t) => t.cwd === work.payload && !t.isSubagent)
        .map((t) => ({
          id: t.sessionId,
          title: t.metadata?.title || t.prompt || 'Untitled task',
          date: t.updatedAt,
          folder: t.cwd,
        }))
    case 'messages': {
      const usage: Usage = { totals: {} }
      const rows = await readConversation(core, work.payload, usage)
      return { rows, usage }
    }
    case 'notes':
    case 'page':
    case 'outputs':
    case 'remove': {
      const { folder, session } = work.payload
      const store = storeFor(folder, session)
      if (work.name === 'notes') return store.notes(work.payload.save)
      if (work.name === 'page')
        return store.page(work.payload.id, work.payload.offset, work.payload.length)
      if (work.name === 'outputs') {
        if (work.payload.stop) await jobs.stop(store, work.payload.stop)
        if (work.payload.remove) await jobs.remove(store, work.payload.remove)
        return jobs.list(store)
      }
      if (session === activeSession) throw Error('Stop this task before deleting it.')
      await Promise.all([jobs.shutdown(store), cache.close(session)])
      await core.delete(session)
      await store.clear()
      return
    }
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
        if (work.name === 'shutdown') await Promise.all([jobs.shutdown(), cache.close(), core.dispose()])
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

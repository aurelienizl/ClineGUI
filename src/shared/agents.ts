import type { Message } from './api'

export type AgentStep = {
  id: string
  name: string
  input: string
  output?: string
  failed?: boolean
  durationMs?: number
}
export type AgentRun = {
  id: string
  task: string
  instructions: string
  status: 'Starting' | 'Running' | 'Needs approval' | 'Stopping' | 'Stopped' | 'Failed' | 'Complete'
  token?: string
  started?: number
  durationMs?: number
  steps: AgentStep[]
  report?: string
  summary?: string
  retry?: string
}
export type AgentUpdate = { kind: 'agent'; id: string } & (
  | { event: 'start'; token: string; started: number }
  | { event: 'approval'; waiting: boolean }
  | { event: 'retry'; attempt: number; maxRetries: number }
  | { event: 'step'; step: AgentStep }
  | { event: 'end'; stepId: string; output: string; failed: boolean; durationMs?: number }
)
export function updateAgent(run: AgentRun, event: AgentUpdate) {
  if (event.event === 'retry') {
    run.retry = 'Retrying request · ' + event.attempt + ' of ' + event.maxRetries
    return
  }
  run.retry = undefined
  if (event.event === 'start') {
    run.token = event.token
    run.started = event.started
    run.status = 'Running'
  } else if (event.event === 'approval') {
    if (run.status !== 'Stopping') run.status = event.waiting ? 'Needs approval' : 'Running'
  } else if (event.event === 'step') {
    run.steps.push(event.step)
    if (run.steps.length > 32) run.steps.shift()
  } else {
    const step = run.steps.findLast((s) => s.id === event.stepId)
    if (step)
      Object.assign(step, { output: event.output, failed: event.failed, durationMs: event.durationMs })
  }
}
export function finishAgent(run: AgentRun, message?: Message, durationMs?: number) {
  run.status =
    !message || run.status === 'Stopping' || message.label?.includes('aborted')
      ? 'Stopped'
      : message.role === 'error'
        ? 'Failed'
        : 'Complete'
  run.token = undefined
  run.retry = undefined
  run.report = message?.text
  run.summary = message?.label
  run.durationMs = durationMs ?? (run.started ? Date.now() - run.started : undefined)
}

export function groupAt(messages: Message[], index: number) {
  const group: AgentRun[] = []
  if (!messages[index - 1]?.agent) {
    while (messages[index]?.agent) group.push(messages[index++]!.agent!)
  }
  return group
}

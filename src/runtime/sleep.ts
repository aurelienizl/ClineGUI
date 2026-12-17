import { createTool } from '@cline/sdk'
import { setTimeout as delay } from 'node:timers/promises'

const maxSeconds = 3600

export const sleepTool = createTool({
  name: 'sleep',
  description:
    'Pause this turn before checking an already running job. Call alone with a whole number of seconds. ' +
    'Prefer this to shell sleep or rapid polling. After waking, check the job status without restarting it.',
  inputSchema: {
    type: 'object',
    properties: { seconds: { type: 'integer', minimum: 1, maximum: maxSeconds } },
    required: ['seconds'],
    additionalProperties: false,
  },
  executionMode: 'sequential',
  retryable: false,
  timeoutMs: (maxSeconds + 1) * 1000,
  async execute(input: unknown, { signal, emitUpdate }) {
    const seconds =
      input && typeof input === 'object' && 'seconds' in input && Object.keys(input).length === 1
        ? input.seconds
        : undefined
    if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > maxSeconds)
      return { isError: true, output: `Provide only seconds, a whole number from 1 to ${maxSeconds}.` }

    signal?.throwIfAborted()
    const duration = seconds + (seconds === 1 ? ' second' : ' seconds')
    const ms = seconds * 1000
    const wakeTime = new Date(Date.now() + ms).toLocaleTimeString()
    emitUpdate?.(`Sleeping for ${duration}… Resuming at ${wakeTime} local time.`)
    await delay(ms, undefined, { signal })
    return `Slept for ${duration}. Check the job status before continuing.`
  },
})

import { STATUS_CODES } from 'node:http'
import { isTransient, maxRetries } from '../shared/retry.ts'
import type { EventData } from '../shared/api'

// Cline 0.2.2's gateway already retries failed requests three times with
// exponential backoff and Retry-After. Observe it, never replay a whole turn.
export function observeRequests(
  notify: (event: EventData) => void,
  request = fetch,
  timeoutSeconds?: number,
) {
  let failures = 0
  let problem = ''

  function failed(message: string, transient: boolean) {
    problem = message
    if (transient && ++failures <= maxRetries) {
      notify({ kind: 'retry', text: message, attempt: failures, maxRetries })
    }
  }

  const monitoredFetch: typeof fetch = async (input, init) => {
    const deadline = timeoutSeconds ? AbortSignal.timeout(timeoutSeconds * 1000) : undefined
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    let response: Response
    try {
      response = await request(
        input,
        deadline ? { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline } : init,
      )
    } catch (error) {
      if (deadline?.aborted && !signal?.aborted) failed('Model request timed out', true)
      else if (!signal?.aborted && !(error instanceof Error && error.name === 'AbortError'))
        failed('Could not connect to the model server', true)
      throw error
    }
    const { status } = response
    if (response.ok) {
      failures = 0
      problem = ''
    } else {
      const description =
        status === 429 ? 'Rate limit reached' : STATUS_CODES[status] || 'Request failed'
      failed(description + ' (HTTP ' + status + ')', isTransient(status))
    }
    return response
  }

  return {
    fetch: monitoredFetch,
    describe(detail: string) {
      return problem && !detail.includes(problem) ? problem + '\n' + detail : detail
    },
  }
}

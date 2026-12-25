import { STATUS_CODES } from 'node:http'
import { connectionIssue } from '../shared/errors.ts'
import { isTransient, maxRetries } from '../shared/retry.ts'
import type { EventData } from '../shared/api'

// Gateways can hide the actual message behind "Provider returned error" in
// both HTTP failures and successful HTTP streams. Keep only a short reason.
function providerReason(json: string) {
  try {
    const error = JSON.parse(json)?.error
    if (!error) return
    const raw = error.metadata?.raw
    const nested = typeof raw === 'string' && raw.trimStart().startsWith('{') ? JSON.parse(raw) : raw
    const message = typeof nested === 'string' ? nested : (nested?.error?.message ?? nested?.message)
    const code = Number(error.code)
    const reason =
      typeof message === 'string' && message.length <= 1000 && !/[<>\r\n]/.test(message)
        ? message.trim()
        : ''
    return (
      reason || (Number.isInteger(code) && code >= 400 && code <= 599 ? 'Provider error ' + code : '')
    )
  } catch {
    // Invalid payloads still reach the SDK unchanged.
  }
}

// Observe complete SSE data lines or one JSON error as the SDK reads them.
// No second reader, no wait for the full stream and no changes to the bytes.
function observeBody(response: Response, notify: (reason: string) => void) {
  const type = response.headers.get('content-type') ?? ''
  const stream = type.includes('text/event-stream')
  if (!response.body || (!stream && !type.includes('json'))) return response
  const decoder = new TextDecoder()
  let pending = ''
  const limit = 32768
  function inspect(line: string) {
    if (line.length > limit || !line.includes('"error"')) return
    const reason = providerReason(stream ? line.replace(/^data:\s*/, '') : line)
    if (reason) notify(reason)
  }
  const reader = response.body.getReader()
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let result
      try {
        result = await reader.read()
      } catch (error) {
        // Chromium reports interrupted transfers differently from Node. The SDK
        // recognizes "terminated" and retries only before any answer was emitted.
        if (
          error instanceof Error &&
          /^net::ERR_(INCOMPLETE_CHUNKED_ENCODING|CONTENT_LENGTH_MISMATCH|CONNECTION_|NETWORK_)/.test(
            error.message,
          )
        )
          throw new TypeError('terminated', { cause: error })
        throw error
      }
      if (result.done) {
        inspect(pending + decoder.decode())
        controller.close()
        return
      }
      const text = pending + decoder.decode(result.value, { stream: true })
      const lines = stream ? text.split('\n') : [text]
      pending = lines.pop()!.slice(0, limit + 1)
      for (const line of lines) inspect(line)
      controller.enqueue(result.value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
  return new Response(body, response)
}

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
      else if (!signal?.aborted && !(error instanceof Error && error.name === 'AbortError')) {
        const issue = connectionIssue(error)
        failed(issue ?? 'Could not connect to the model server', !issue)
      }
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
    const statusMessage = problem
    return observeBody(response, (reason) => {
      problem = statusMessage ? statusMessage + '\n' + reason : reason
    })
  }

  return {
    fetch: monitoredFetch,
    describe(detail: string) {
      if (detail.trim() === 'Provider returned error')
        return (
          problem ||
          'The model provider returned an error without further details. Check the endpoint logs or retry the request.'
        )
      return problem && !detail.includes(problem) ? problem + '\n' + detail : detail
    },
  }
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observeRequests } from '../src/runtime/requests.ts'
import { redact } from '../src/shared/errors.ts'
import { retryAfter } from '../src/shared/retry.ts'

test('observing SDK attempts never replays requests and resets after recovery', async () => {
  const events = []
  const statuses = [408, 409, 429, 500, 200, 503, 401]
  const monitor = observeRequests(
    (event) => events.push(event),
    async () => new Response('detail', { status: statuses.shift() }),
  )
  for (let i = 0; i < 5; i++) {
    const response = await monitor.fetch('url')
    assert.equal(await response.text(), 'detail')
  }
  assert.deepEqual(
    events.map((event) => event.attempt),
    [1, 2, 3],
  )
  assert.equal(monitor.describe('ok'), 'ok')
  await monitor.fetch('url')
  assert.equal(events.at(-1).attempt, 1)
  await monitor.fetch('url')
  assert.equal(events.length, 4)
  assert.match(monitor.describe('Invalid key'), /401.*\nInvalid key/)
  assert.equal(statuses.length, 0)
})

test('aborts remain silent, network failures keep their original error', async () => {
  const events = []
  const error = new TypeError('offline')
  const monitor = observeRequests(
    (event) => events.push(event),
    async () => {
      throw error
    },
  )
  await assert.rejects(monitor.fetch('url', { signal: AbortSignal.abort() }), error)
  assert.equal(events.length, 0)
  await assert.rejects(monitor.fetch('url'), error)
  assert.equal(events[0].attempt, 1)
  assert.match(monitor.describe(error.message), /connect.*\noffline/)
})

test('discovery recognizes retry hints in milliseconds, seconds and HTTP dates', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
  assert.equal(retryAfter(new Headers({ 'retry-after-ms': '350', 'retry-after': '9' })), 350)
  assert.equal(retryAfter(new Headers({ 'retry-after': '3' })), 3000)
  assert.equal(retryAfter(new Headers({ 'retry-after': 'Thu, 01 Jan 2026 00:00:05 GMT' })), 5000)
  for (const value of ['invalid', '-1', '600'])
    assert.equal(retryAfter(new Headers({ 'retry-after': value })), undefined)
})

test('error details mask repeated and overlapping credentials', () => {
  assert.equal(redact('Bearer token token', ['token', '', 'Bearer token']), '[redacted] [redacted]')
})

test('HTTP and streamed gateway failures surface only the upstream message and preserve SDK bytes', async () => {
  const error = JSON.stringify({
    error: {
      message: 'Provider returned error',
      metadata: {
        raw: JSON.stringify({ error: { message: 'Too many input tokens', debug: 'private trace' } }),
      },
    },
  })
  for (const status of [400, 200]) {
    const payload = status === 400 ? error : 'data: ' + error + '\r\n\r\ndata: [DONE]\n\n'
    const bytes = new TextEncoder().encode(payload)
    const monitor = observeRequests(
      () => {},
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(bytes.slice(0, 12))
              c.enqueue(bytes.slice(12))
              c.close()
            },
          }),
          {
            status,
            headers: { 'content-type': status === 400 ? 'application/json' : 'text/event-stream' },
          },
        ),
    )
    const response = await monitor.fetch('url')
    assert.equal(await response.text(), payload)
    const message = monitor.describe('Provider returned error')
    assert.match(message, /Too many input tokens/)
    assert.doesNotMatch(message, /private trace|Provider returned error/)
    assert.equal(message.includes('HTTP 400'), status === 400)
  }
})

test('gateway diagnostics ignore oversized data, malformed JSON and normal model text', async () => {
  for (const payload of [
    '{',
    '{"error":{"metadata":{"raw":"' + 'a'.repeat(34000) + '"}}}',
    '{"choices":[{"delta":{"content":"error"}}]}',
  ]) {
    const monitor = observeRequests(
      () => {},
      async () =>
        new Response('data: ' + payload + '\n\n', { headers: { 'content-type': 'text/event-stream' } }),
    )
    await (await monitor.fetch('url')).text()
    assert.equal(monitor.describe('test'), 'test')
  }
})

test('model connection diagnostics classify proxy, DNS and trust failures without quoting the request', async () => {
  for (const [code, expected] of [
    ['ERR_PROXY_CONNECTION_FAILED', /proxy/],
    ['ERR_TUNNEL_CONNECTION_FAILED', /proxy/],
    ['ERR_CERT_AUTHORITY_INVALID', /trusted certificates/],
    ['ERR_NAME_NOT_RESOLVED', /resolve/],
    ['ERR_PROXY_AUTH_REQUESTED', /sign-in/],
  ]) {
    const monitor = observeRequests(
      () => {},
      async () => {
        throw Error('net::' + code + ' private-url')
      },
    )
    await assert.rejects(monitor.fetch('url'))
    const text = monitor.describe('Provider returned error')
    assert.match(text, expected)
    assert.doesNotMatch(text, /private-url/)
  }
})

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

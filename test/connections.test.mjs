import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { discoverModels, headerId, resolveCredentials } from '../src/desktop/connections.ts'

const url = 'https://example.test/v1'
const profile = { id: 'one', url, headers: [{ name: 'X-Tenant', saved: true }] }
const secrets = new Map([
  ['one', 'key'],
  [headerId('one', 'X-TENANT'), 'tenant'],
])

test('saved credentials can be retained, replaced or explicitly cleared', () => {
  assert.deepEqual(resolveCredentials(profile, url, secrets), {
    key: 'key',
    headers: { 'x-tenant': 'tenant' },
  })
  const changed = { ...profile, url: url + '/other' }
  assert.throws(() => resolveCredentials(changed, url, secrets, 'replacement'), /new URL/)
  assert.throws(() => resolveCredentials({ ...changed, headers: [] }, url, secrets), /new URL/)
  assert.deepEqual(resolveCredentials({ ...changed, headers: [] }, url, secrets, ''), {
    key: '',
    headers: {},
  })
  assert.deepEqual(
    resolveCredentials(
      { ...changed, headers: [{ name: ' X-NEW ', value: 'value' }] },
      url,
      secrets,
      'replacement',
    ),
    { key: 'replacement', headers: { 'x-new': 'value' } },
  )
})

test('the official OpenAI endpoint requires secure transport and authentication on every request', () => {
  const endpoint = { ...profile, url: 'https://API.openai.com./v1', headers: [] }
  const resolve = (p, key) => resolveCredentials(p, p.url, new Map(), key)
  assert.throws(() => resolve(endpoint), /API key/)
  assert.throws(() => resolve(endpoint, '  '), /API key/)
  assert.throws(() => resolve({ ...endpoint, url: 'http://api.openai.com/v1' }, 'key'), /HTTPS/)
  assert.equal(resolve(endpoint, ' key ').key, 'key')
  assert.equal(
    resolve({ ...endpoint, headers: [{ name: 'Authorization', value: 'Custom key' }] }).headers
      .authorization,
    'Custom key',
  )
  assert.equal(resolve({ ...endpoint, url: 'http://localhost:8000/v1' }).key, '')
})

test('header validation catches duplicates, incomplete pairs and invalid characters', () => {
  const header = (name, value) => ({ name, value, saved: false })
  const resolve = (...headers) => resolveCredentials({ ...profile, headers }, url, secrets)
  assert.throws(() => resolve(header('X-One', 'a'), header(' x-one ', 'b')), /unique/)
  assert.throws(() => resolve(header('x-one', '')), /both/)
  assert.throws(() => resolve(header('x-one', 'a\nb')), /Invalid HTTP/)
  assert.throws(() => resolve(header('invalid name', 'a')), /Invalid HTTP/)
})

test('model discovery preserves the URL prefix and explicit authorization, deduplicating IDs', async (t) => {
  let request
  const server = createServer((req, res) => {
    request = req
    res.end(JSON.stringify({ data: [{ id: 'z' }, null, { id: 'a' }, { id: 'a' }, { id: '  ' }, {}] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/team/v1/?version=1'
  const headers = { authorization: 'Custom value' }
  assert.deepEqual(await discoverModels(endpoint, { key: 'ignored', headers }), ['a', 'z'])
  assert.equal(request.url, '/team/v1/models?version=1')
  assert.equal(request.headers.authorization, 'Custom value')
})

test('malformed model lists do not expose response bodies in discovery errors', async (t) => {
  const payloads = ['private gateway response', 'null', '{"data":{}}']
  const server = createServer((_req, res) => res.end(payloads.shift()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const endpoint = 'http://127.0.0.1:' + server.address().port
  for (let i = 0; i < 3; i++) {
    await assert.rejects(discoverModels(endpoint, { key: '', headers: {} }), {
      message: 'Expected an OpenAI model list.',
    })
  }
})

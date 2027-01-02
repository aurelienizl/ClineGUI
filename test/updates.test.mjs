import assert from 'node:assert/strict'
import { test } from 'node:test'
import { updates } from '../src/desktop/updates.ts'

test('one startup request, manual refresh and only validated GitHub release links', async () => {
  let calls = 0
  let release = { tag_name: 'v2.10.0', html_url: 'https://example.org/' }
  const opened = []
  const updater = updates(
    '2.9.9',
    async (url, options) => {
      calls++
      assert.equal(url, 'https://api.github.com/repos/aurelienizl/ClineGUI/releases/latest')
      assert.equal(options.credentials, 'omit')
      assert.equal(options.redirect, 'error')
      assert.ok(options.signal)
      return Response.json(release)
    },
    async (url) => opened.push(url),
  )
  await updater.openUpdate()
  assert.equal(await updater.checkUpdate(false), 'v2.10.0')
  assert.equal(await updater.checkUpdate(false), 'v2.10.0')
  assert.equal(calls, 1)
  await updater.openUpdate()
  for (const tag_name of ['v2.9.9', 'v2.9.8', 'v1.99.99']) {
    release = { tag_name }
    assert.equal(await updater.checkUpdate(true), '')
  }
  assert.equal(calls, 4)
  for (const entry of [
    { tag_name: 'v3.0.0-rc.1' },
    { tag_name: 'v3.0.0', draft: true },
    { tag_name: 'v3.0.0', prerelease: true },
    { tag_name: 'v3.0.0/../../other' },
    {},
  ]) {
    release = entry
    await assert.rejects(updater.checkUpdate(true))
    await updater.openUpdate()
  }
  assert.deepEqual(opened, ['https://github.com/aurelienizl/ClineGUI/releases/tag/v2.10.0'])
})

test('offline startup is cached and manual checks can recover from rate limiting', async () => {
  let calls = 0
  const updater = updates(
    '2.6.0',
    async () => {
      if (++calls === 1) throw Error('offline')
      if (calls === 2) return new Response(null, { status: 403 })
      return Response.json({ tag_name: 'v2.6.1' })
    },
    assert.fail,
  )
  await assert.rejects(updater.checkUpdate(false), /offline/)
  await assert.rejects(updater.checkUpdate(false), /offline/)
  await assert.rejects(updater.checkUpdate(true), /unavailable/)
  assert.equal(await updater.checkUpdate(true), 'v2.6.1')
})

test('stable release supersedes its matching release candidate', async () => {
  const updater = updates('2.6.0-rc.1', async () => Response.json({ tag_name: 'v2.6.0' }), assert.fail)
  assert.equal(await updater.checkUpdate(false), 'v2.6.0')
})

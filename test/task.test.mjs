import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, access } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { Jobs } from '../src/runtime/jobs.ts'
import { TaskStore, taskPrompt } from '../src/runtime/task-store.ts'

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'tasks-'))
  const events = []
  const jobs = new Jobs((session, count) => events.push([session, count]))
  t.after(async () => {
    await jobs.shutdown()
    await rm(root, { recursive: true, force: true })
  })
  const store = new TaskStore(root, root, 'one')
  return { jobs, events, store, other: new TaskStore(root, root, 'two'), root }
}

test('notes and output persist per task and clear on deletion', async (t) => {
  const { root, store, other } = await setup(t)
  const value = { instructions: 'check limits', notebook: 'local', share: false }
  await store.notes(value)
  assert.doesNotMatch(taskPrompt(await store.notes()), /local/)
  assert.match(taskPrompt({ ...value, share: true }), /local/)
  await assert.rejects(store.notes({ ...value, notebook: 'x'.repeat(32001) }))
  assert.equal((await other.notes()).instructions, '')
  const full = '0123456789😀'.repeat(2000)
  const preview = await store.capture('command', full)
  const reopened = new TaskStore(root, root, 'one')
  assert.deepEqual(await reopened.notes(), value)
  const [entry] = await reopened.list()
  assert.ok(preview.includes(entry.id) && preview.length < 12000)
  await assert.rejects(other.page(entry.id), /ENOENT/)
  await assert.rejects(store.page('../notes.json'), /Invalid/)
  await assert.rejects(store.page(entry.id, 0, -1), /Invalid/)
  let next = 0,
    text = ''
  while (next < entry.bytes) {
    const page = await store.page(entry.id, next, 801)
    text += page.text
    next = page.next
  }
  assert.equal(text, full)
  assert.equal((await store.page(entry.id, -4)).text, '😀')
  await store.clear()
  assert.deepEqual(await store.list(), [])
  assert.deepEqual(await store.notes(), await other.notes())
})
test('completed and failed jobs keep combined output and exit status after restart', async (t) => {
  const { store, jobs, events, root } = await setup(t)
  const id = await jobs.start(store, 'echo first; echo diagnostic >&2; exit 7')
  for (let n = 0; n < 100 && events.length < 2; n++) await delay(20)
  assert.deepEqual(events, [
    ['one', 1],
    ['one', 0],
  ])
  const [entry] = await new TaskStore(root, root, 'one').list()
  assert.equal(entry.state, 'failed')
  assert.equal(entry.code, 7)
  assert.match((await store.page(id)).text, /diagnostic/)
  await jobs.remove(store, id)
  assert.deepEqual(await store.list(), [])
  await store.create('missing worker')
  assert.equal((await store.list())[0].state, 'interrupted')
})
test('stopping a task cancels child processes and leaves other tasks running', async (t) => {
  const { jobs, store, other, root } = await setup(t)
  await writeFile(join(root, 'child.sh'), 'echo ready; sleep 1; echo leaked > marker')
  const id = await jobs.start(store, 'bash child.sh & wait')
  const second = await jobs.start(other, 'sleep 30')
  for (let n = 0; n < 100 && !(await store.page(id)).text; n++) await delay(20)
  assert.match((await store.page(id)).text, /ready/)
  await assert.rejects(jobs.stop(other, id), /no longer/)
  await assert.rejects(jobs.remove(store, id), /Stop/)
  await jobs.shutdown(store)
  assert.equal((await jobs.list(other))[0].id, second)
  assert.equal((await jobs.list(other))[0].state, 'running')
  assert.equal((await store.list())[0].state, 'stopped')
  await delay(1100)
  await assert.rejects(access(join(root, 'marker')), /ENOENT/)
})

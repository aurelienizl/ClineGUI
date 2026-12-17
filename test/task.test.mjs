import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, access } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { blankNotes } from '../src/shared/task.ts'
import { NotebookVault } from '../src/desktop/notebook.ts'
import { notebookTools } from '../src/runtime/notebook.ts'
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
  const value = await store.notes({
    ...blankNotes(),
    instructions: 'check limits',
    entries: [{ key: 'Version', value: '1.2' }],
  })
  assert.match(taskPrompt(value), /Version/)
  await assert.rejects(store.notes({ ...value, entries: [{ key: 'test', value: 'x'.repeat(32001) }] }))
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

test('notebook tools preserve user instructions, isolate SSH credentials and reject stale edits', async (t) => {
  const { store, root } = await setup(t)
  const initial = await store.notes({
    ...blankNotes(),
    instructions: 'Always use UTC',
    privateNote: 'legacy-private',
    passwords: [{ host: 'alice@server', port: 22, value: 'os:token' }],
  })
  const notices = []
  const plan = notebookTools(store, initial, false, assert.fail)
  assert.deepEqual(
    plan.map((t) => t.name),
    ['notebook_read'],
  )
  const [read, write] = notebookTools(store, initial, true, (n) => notices.push(n))
  const set = (value) => write.execute({ action: 'set', key: 'OS', value })
  const concurrent = new TaskStore(root, root, 'one')
  const results = await Promise.allSettled([
    concurrent.notes({ ...initial, entries: [{ key: 'os', value: 'Ubuntu' }] }),
    store.notes(initial),
  ])
  assert.deepEqual(
    results.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal((await set('old')).isError, true)
  const found = await read.execute({})
  assert.deepEqual(found.output, {
    entries: [{ key: 'os', value: 'Ubuntu' }],
    sshTargets: [{ host: 'alice@server', port: 22 }],
  })
  assert.doesNotMatch(taskPrompt(initial), /legacy-private|os:token/)
  assert.equal((await set('Ubuntu 24.04')).output.revision, 3)
  assert.deepEqual(notices[0].entries, [{ key: 'OS', value: 'Ubuntu 24.04' }])
  assert.equal((await write.execute({ action: 'delete', key: 'os' })).output.revision, 4)
  assert.deepEqual(await store.notes(), { ...initial, revision: 4 })
})

test('old private notebook text stays local until explicitly imported', async (t) => {
  const { store } = await setup(t)
  await store.notes(blankNotes())
  for (const share of [true, false]) {
    await writeFile(
      join(store.dir, 'notes.json'),
      JSON.stringify({ instructions: 'test', notebook: 'old-text', share }),
    )
    const notes = await store.notes()
    assert.equal(taskPrompt(notes).includes('old-text'), share)
    assert.equal(notes.privateNote, share ? undefined : 'old-text')
    assert.equal(notes.entries.length, share ? 1 : 0)
  }
})

test('passwords are bound to a login and task, masked on return and session-only without secure storage', () => {
  const codec = { encryptString: (text) => Buffer.from(text), decryptString: (data) => data.toString() }
  const vault = new NotebookVault(codec)
  const login = { host: 'dev@box', port: 22, value: 'fake-password' }
  const notes = { ...blankNotes(), passwords: [login] }
  for (const secure of [true, false]) {
    const sealed = vault.seal('a', notes, blankNotes(), secure)
    assert.ok(!JSON.stringify(sealed).includes(login.value))
    const visible = vault.visible('a', sealed, secure)
    assert.deepEqual(visible.passwords, [{ ...login, value: '', saved: true }])
    assert.deepEqual(vault.seal('a', visible, sealed, secure), sealed)
    assert.deepEqual(vault.credentials('b', sealed, secure), [])
    assert.deepEqual(vault.credentials('a', sealed, secure), [login])
    const reopened = new NotebookVault(codec)
    assert.equal(reopened.visible('a', sealed, secure).passwords[0].saved, secure)
    for (const change of [{ port: 80 }, { host: 'dev@other' }]) {
      assert.deepEqual(
        vault.credentials(
          'a',
          { ...sealed, passwords: [{ ...sealed.passwords[0], ...change }] },
          secure,
        ),
        [],
      )
      assert.throws(
        () =>
          vault.seal(
            'a',
            { ...visible, passwords: [{ ...visible.passwords[0], ...change }] },
            sealed,
            secure,
          ),
        /password/,
      )
    }
    vault.forget('a')
    if (!secure) assert.deepEqual(vault.credentials('a', sealed, false), [])
  }
})

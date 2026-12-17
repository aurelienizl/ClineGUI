import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, access } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { blankNotes } from '../src/shared/task.ts'
import { SecretVault } from '../src/desktop/secret-vault.ts'
import { expandInput } from '../src/runtime/expansion.ts'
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
    markdown: '## Version\n1.2',
  })
  assert.match(taskPrompt(value), /Version/)
  await assert.rejects(store.notes({ ...value, markdown: 'x'.repeat(64001) }))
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

test('Markdown and variable tools protect private fields and reject stale edits', async (t) => {
  const { store, root } = await setup(t)
  const initial = await store.notes({
    ...blankNotes(),
    instructions: 'Always use UTC',
    privateNote: 'legacy-private',
    secrets: [{ name: 'LOGIN', ssh: { host: 'alice@server', port: 22 }, value: 'os:token' }],
  })
  const notices = []
  assert.deepEqual(
    notebookTools(store, initial, false, assert.fail).map((t) => t.name),
    ['notebook_read', 'variables_read'],
  )
  const tools = notebookTools(store, initial, true, (n) => notices.push(n))
  const call = (name, input = {}) => tools.find((tool) => tool.name === name).execute(input)
  const concurrent = new TaskStore(root, root, 'one')
  const results = await Promise.allSettled([
    concurrent.notes({ ...initial, markdown: 'one two one' }),
    store.notes(initial),
  ])
  assert.deepEqual(
    results.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal((await call('notebook_append', { text: 'old' })).isError, true)
  assert.equal((await call('notebook_read')).output.markdown, 'one two one')
  assert.equal((await call('notebook_edit', { before: 'one', after: 'ambiguous' })).isError, true)
  await call('notebook_edit', { before: 'two', after: '$&' })
  await call('notebook_append', { text: '## Finding' })
  assert.equal(notices.at(-1).markdown, 'one $& one\n\n## Finding')
  assert.equal((await call('variable_set', { name: 'LOGIN', value: 'override' })).isError, true)
  assert.equal((await call('variable_delete', { name: 'LOGIN' })).isError, true)
  await call('variable_set', { name: 'OS', value: 'Ubuntu' })
  await call('variable_set', { name: 'OS', value: 'Debian' })
  assert.deepEqual((await call('variables_read')).output, {
    variables: [{ name: 'OS', value: 'Debian' }],
    secrets: [{ name: 'LOGIN', ssh: { host: 'alice@server', port: 22 } }],
  })
  await call('variable_delete', { name: 'OS' })
  assert.deepEqual(await store.notes(), {
    ...initial,
    revision: 7,
    markdown: 'one $& one\n\n## Finding',
  })
  assert.doesNotMatch(taskPrompt(initial), /legacy-private|os:token/)
})

test('expansion is single pass, preserves the request and enforces the secret destination', () => {
  const notes = {
    ...blankNotes(),
    variables: [
      { name: 'HOST', value: 'staging' },
      { name: 'NESTED', value: '{{HOST}}' },
    ],
    secrets: [{ name: 'PASS', value: 'private', ssh: { host: 'alice@staging', port: 22 } }],
  }
  const args = { host: 'alice@{{HOST}}', port: 22, password: '{{PASS}}' }
  assert.deepEqual(expandInput(args, notes, true), { ...args, host: 'alice@staging' })
  assert.equal(args.host, 'alice@{{HOST}}')
  assert.deepEqual(expandInput({ commands: ['echo {{HOST}} {{NESTED}}'] }, notes), {
    commands: ['echo staging {{HOST}}'],
  })
  for (const input of [{ command: 'echo {{PASS}}' }, '{{UNKNOWN}}', args])
    assert.throws(() => expandInput(input, notes))
  for (const change of [
    { port: 80 },
    { host: 'other@staging' },
    { password: 'raw' },
    { password: '{{HOST}}' },
    { credential: 'raw' },
  ])
    assert.throws(() => expandInput({ ...args, ...change }, notes, true))
})

test('previous shared table becomes Markdown and retains its encrypted logins', async (t) => {
  const { store } = await setup(t)
  await store.notes(blankNotes())
  const vault = new SecretVault({ decryptString: (b) => b.toString() })
  const value =
    'os:' + Buffer.from(JSON.stringify(['scope', 'dev@host', 22, 'fixture'])).toString('base64')
  await writeFile(
    join(store.dir, 'notes.json'),
    JSON.stringify({
      instructions: 'test',
      revision: 2,
      entries: [{ key: 'OS', value: 'Linux' }],
      passwords: [{ host: 'dev@host', port: 22, value }],
    }),
  )
  const notes = await store.notes()
  assert.equal(notes.markdown, '## OS\n\nLinux')
  assert.equal(notes.secrets[0].name, 'SSH_PASSWORD')
  assert.equal(vault.credentials('scope', notes, true)[0].value, 'fixture')
  assert.doesNotMatch(taskPrompt(notes), /fixture|os:/)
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
    assert.equal(notes.markdown, share ? 'old-text' : '')
  }
})

test('secrets are bound to a login and task, masked on return and session-only without secure storage', () => {
  const codec = { encryptString: (text) => Buffer.from(text), decryptString: (data) => data.toString() }
  const vault = new SecretVault(codec)
  const login = { name: 'PASS', ssh: { host: 'dev@box', port: 22 }, value: 'fake-password' }
  const notes = { ...blankNotes(), secrets: [login] }
  for (const secure of [true, false]) {
    const sealed = vault.seal('a', notes, blankNotes(), secure)
    assert.ok(!JSON.stringify(sealed).includes(login.value))
    const visible = vault.visible('a', sealed, secure)
    assert.deepEqual(visible.secrets, [{ ...login, value: '', saved: true }])
    assert.deepEqual(vault.seal('a', visible, sealed, secure), sealed)
    assert.deepEqual(vault.credentials('b', sealed, secure), [])
    assert.deepEqual(vault.credentials('a', sealed, secure), [login])
    const reopened = new SecretVault(codec)
    assert.equal(reopened.visible('a', sealed, secure).secrets[0].saved, secure)
    for (const change of [
      { ssh: { ...login.ssh, port: 80 } },
      { ssh: { ...login.ssh, host: 'dev@other' } },
      { name: 'OTHER' },
    ]) {
      assert.deepEqual(
        vault.credentials('a', { ...sealed, secrets: [{ ...sealed.secrets[0], ...change }] }, secure),
        [],
      )
      assert.throws(
        () =>
          vault.seal(
            'a',
            { ...visible, secrets: [{ ...visible.secrets[0], ...change }] },
            sealed,
            secure,
          ),
        /secret/,
      )
    }
    vault.forget('a')
    if (!secure) assert.deepEqual(vault.credentials('a', sealed, false), [])
  }
})

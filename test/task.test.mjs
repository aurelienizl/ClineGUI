import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, readFile, writeFile, access } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { blankNotes } from '../src/shared/task.ts'
import { expandInput } from '../src/runtime/expansion.ts'
import { memoryHooks, notebookTools } from '../src/runtime/notebook.ts'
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
  await assert.rejects(store.page('../memory.json'), /Invalid/)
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
test('output pages align both ends to complete UTF-8 characters', async (t) => {
  const { store } = await setup(t)
  const { id } = await store.create('unicode')
  const prefix = 'a'.repeat(8191)
  const suffix = 'b'.repeat(8191)
  await writeFile(store.path(id), prefix + '😀' + suffix)
  const first = await store.page(id)
  const second = await store.page(id, 8192)
  const last = await store.page(id, -8192)
  assert.equal(first.next, second.start)
  assert.equal(last.start, prefix.length)
  assert.equal(last.text, '😀' + suffix)
  assert.equal(last.next, last.total)
  assert.equal(first.text + second.text + (await store.page(id, 16384)).text, prefix + last.text)
  for (const offset of [8191, 8192, 8193, 8194]) {
    const glyph = await store.page(id, offset, 1)
    assert.equal(glyph.text, '😀')
    assert.equal(glyph.start, prefix.length)
    assert.equal(glyph.next, prefix.length + 4)
  }
  assert.equal((await store.page(id, last.total)).text, '')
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

test('Markdown and variable tools share revisions and reject stale edits', async (t) => {
  const { store, root } = await setup(t)
  const initial = await store.notes({
    ...blankNotes(),
    instructions: 'Always use UTC',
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
  assert.equal((await call('notebook_update', { section: '', text: 'bad' })).isError, true)
  await call('notebook_update', { section: 'Finding', text: 'old' })
  await call('notebook_update', { section: 'Finding', text: '$&' })
  assert.equal(notices.at(-1).markdown, 'one two one\n\n## Finding\n$&')
  assert.equal((await call('variable_set', { name: 'invalid', value: 'override' })).isError, true)
  assert.equal((await call('variable_delete', { name: 'MISSING' })).isError, true)
  await call('variable_set', { name: 'OS', value: 'Ubuntu' })
  await call('variable_set', { name: 'OS', value: 'Debian' })
  assert.deepEqual((await call('variables_read')).output, {
    variables: [{ name: 'OS', value: 'Debian' }],
  })
  await call('variable_delete', { name: 'OS' })
  assert.deepEqual(await store.notes(), {
    ...initial,
    revision: 7,
    markdown: 'one two one\n\n## Finding\n$&',
  })
})

test('task memory keeps supported fields and drops old credentials without converting them', async (t) => {
  const { store } = await setup(t)
  const notes = await store.notes({
    ...blankNotes(),
    markdown: 'Status',
    variables: [{ name: 'HOST', value: 'staging' }],
  })
  const file = join(store.dir, 'memory.json')
  await writeFile(
    file,
    JSON.stringify({
      ...notes,
      secrets: [{ name: 'LOGIN', value: 'os:private', ssh: { host: 'alice@server', port: 22 } }],
    }),
  )
  const loaded = await store.notes()
  assert.deepEqual(loaded, notes)
  assert.doesNotMatch(taskPrompt(loaded), /LOGIN|os:private|alice@server/)
  assert.throws(() => expandInput('{{LOGIN}}', loaded), /Unknown task variable/)
  const saved = await store.notes(loaded)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { ...notes, revision: saved.revision })
})

test('task prompts explain reuse and only suggest tools available in the current mode', () => {
  const notes = { ...blankNotes(), variables: [{ name: 'HOST', value: 'staging' }] }
  const act = taskPrompt(notes)
  assert.match(act, /variable_set.*reuse/)
  assert.match(act, /variable_delete/)
  assert.match(act, /run_commands.*job_start/)
  assert.match(act, /Never store credentials/)
  const plan = taskPrompt(notes, true, false)
  assert.match(plan, /variables_read/)
  assert.match(plan, /\{\{HOST\}\}/)
  assert.doesNotMatch(plan, /variable_set|variable_delete|run_commands|job_start/)
  const text = taskPrompt(notes, false)
  assert.match(text, /staging/)
  assert.doesNotMatch(text, /variables_read|variable_set|variable_delete|\{\{NAME\}\}/)
})

test('expansion is single pass, preserves the request and rejects missing names', () => {
  const notes = {
    ...blankNotes(),
    variables: [
      { name: 'HOST', value: 'staging' },
      { name: 'NESTED', value: '{{HOST}}' },
    ],
  }
  const args = { host: 'alice@{{HOST}}', port: 22 }
  assert.deepEqual(expandInput(args, notes), { ...args, host: 'alice@staging' })
  assert.equal(args.host, 'alice@{{HOST}}')
  assert.deepEqual(expandInput({ commands: ['echo {{HOST}} {{NESTED}}'] }, notes), {
    commands: ['echo staging {{HOST}}'],
  })
  assert.throws(() => expandInput({ command: 'echo {{UNKNOWN}}' }, notes), /variables_read/)
})

test('the 1 MiB substitution budget counts UTF-8 bytes across arguments', () => {
  const notes = { ...blankNotes(), variables: [{ name: 'TEXT', value: '😀'.repeat(4096) }] }
  const input = Array(64).fill('{{TEXT}}')
  assert.equal(expandInput(input, notes).length, input.length)
  assert.throws(() => expandInput([...input, '{{TEXT}}'], notes), /1 MiB/)
})

test('notebook accepts blank optional sections and Markdown from the model', async (t) => {
  const { store } = await setup(t)
  const tools = notebookTools(store, blankNotes(), true, () => {})
  const call = (name, input) => tools.find((t) => t.name === name).execute(input)
  const text = '## Verified: Workspace Overview\n\n**Project:** a documentation tool'
  assert.ok((await call('notebook_append', { section: '', text })).output.saved)
  assert.equal((await call('notebook_read', { section: '  ' })).output.markdown, text)
  const section = 'Workspace mapping'
  const body = '## Summary\n\n92 files\n### Checks\n```md\n## Example\n```'
  assert.ok((await call('notebook_update', { section, text: body })).output.saved)
  assert.equal(
    (await call('notebook_read', { section: '## Workspace mapping' })).output.markdown,
    '**Summary**\n\n92 files\n**Checks**\n```md\n## Example\n```',
  )
  assert.ok(
    (await call('notebook_append', { section, text: '## Workspace mapping\nVerified' })).output.saved,
  )
  assert.match((await store.notes()).markdown, /```\n\nVerified$/)
  assert.ok((await call('notebook_update', { section, text: '## Workspace mapping' })).isError)
  assert.ok((await call('notebook_update', { section: 'Bad\nname', text: 'draft' })).isError)
})

test('section tools update only the requested body and keep fenced headings and nested sections intact', async (t) => {
  const { store } = await setup(t)
  const initial = await store.notes({
    ...blankNotes(),
    markdown: '# Project\r\n\r\n## State\r\nold\r\n\r\n### Detail\r\n~~~md\r\n## State\r\n~~~\r\n',
  })
  const tools = notebookTools(store, initial, true, () => {})
  const call = (name, input) => tools.find((t) => t.name === name).execute(input)
  assert.equal((await call('notebook_read', { section: 'state' })).output.markdown, 'old')
  await call('notebook_update', { section: 'STATE', text: 'done' })
  await call('notebook_append', { section: 'State', text: 'verified' })
  assert.equal((await store.notes()).markdown, initial.markdown.replace('old', 'done\r\n\r\nverified'))
  await call('notebook_update', { section: '## State', text: '## STATE\n### Checks\npassed' })
  assert.equal((await store.notes()).markdown, initial.markdown.replace('old', '**Checks**\r\npassed'))
  await call('notebook_append', { text: '## State\nother' })
  assert.ok((await call('notebook_read', { section: 'State' })).isError)
  assert.ok((await call('notebook_update', { section: 'State', text: 'conflict' })).isError)
  assert.equal((await store.notebookHistory()).length, 5)
})

test('long notebooks keep decisions, recent findings and the end of the document in bounded context', async (t) => {
  const { store } = await setup(t)
  const markdown =
    '## Decisions\nUse SQLite\n## Logs\n' +
    'old-'.repeat(2500) +
    '\n## Current state\nReview pending\n## Findings\n' +
    'x'.repeat(5000) +
    'last finding'
  const notes = await store.notes({ ...blankNotes(), markdown })
  const prompt = taskPrompt(notes)
  assert.match(prompt, /Use SQLite/)
  assert.match(prompt, /Review pending/)
  assert.match(prompt, /last finding/)
  const tools = notebookTools(store, notes, true, () => {})
  const update = () =>
    tools
      .find((tool) => tool.name === 'notebook_update')
      .execute({ section: 'Decisions', text: 'Keep SQLite' })
  assert.equal((await update()).isError, true)
  await tools.find((tool) => tool.name === 'notebook_read').execute({ section: 'Decisions' })
  assert.equal((await update()).output.saved, true)
  assert.match((await store.notes()).markdown, /Keep SQLite/)
  assert.ok(prompt.length < 6000)
  assert.doesNotMatch(taskPrompt(notes, true, true, true), /notebook_update|variable_set/)
  assert.doesNotMatch(taskPrompt(notes, true, false), /notebook_update/)
})

test('history stores ten previous Markdown versions, isolated from instructions, variables and other tasks', async (t) => {
  const { store, other, root } = await setup(t)
  let notes = blankNotes()
  for (let n = 1; n <= 13; n++) notes = await store.notes({ ...notes, markdown: 'note ' + n }, 'Cline')
  await store.notes({ ...notes, instructions: 'stable', variables: [{ name: 'HOST', value: 'stage' }] })
  const versions = await new TaskStore(root, root, 'one').notebookHistory()
  assert.equal(versions.length, 10)
  assert.equal(versions[0].markdown, 'note 12')
  assert.equal(versions[0].changedBy, 'Cline')
  assert.equal(versions.at(-1).markdown, 'note 3')
  assert.doesNotMatch(JSON.stringify(versions), /stable|stage/)
  assert.deepEqual(await other.notebookHistory(), [])
  assert.doesNotMatch(taskPrompt(await store.notes()), /note 12/)
})

test('memory reminders follow milestones once per iteration and preserve captured tool output', async () => {
  const base = { result: { output: 'saved preview' } }
  const hooks = memoryHooks({ afterTool: () => base })
  const call = (name, iteration) =>
    hooks.afterTool({ tool: { name }, snapshot: { iteration }, result: {} })
  for (let i = 1; i <= 4; i++) assert.equal(await call('read_files', i), base)
  const fifth = await call('run_commands', 5)
  assert.match(fifth.appendContext, /notebook/)
  assert.equal(fifth.result, base.result)
  assert.match((await call('spawn_agent', 6)).appendContext, /notebook/)
  assert.equal(await call('spawn_agent', 6), base)
  assert.equal(await call('notebook_update', 7), base)
})

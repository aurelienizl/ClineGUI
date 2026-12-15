import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { startModelServer } from './model-server.mjs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'

const lines = (label) => Array.from({ length: 400 }, (_, i) => label + ' ' + (i + 1)).join('\n')

test('desktop workflow', { timeout: 90000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'clinegui-'))
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  await writeFile(join(folder, 'hello.md'), '# Hello')
  await writeFile(join(folder, 'scroll.txt'), lines('Before'))
  await writeFile(join(folder, 'sparse.txt'), lines('Unchanged'))
  const git = (...args) => execFileSync('git', args, { cwd: folder })
  git('init', '-q')
  git('add', 'hello.md', 'scroll.txt', 'sparse.txt')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Initial')
  const server = await startModelServer(t)
  app = await _electron.launch({
    executablePath: process.env.GUI_BINARY || 'node_modules/electron/dist/electron',
    args: [
      ...(process.env.GUI_BINARY ? [] : ['.']),
      '--user-data-dir=' + join(folder, '.git', 'profile'),
    ],
    timeout: 15000,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text())
  })
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, folder)
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  try {
    const ui = { app, page, click, folder, server, git }
    await configureConnection(ui)
    await exerciseTerminal(ui)
    await editDocument(ui)
    await resumeConversation(ui)
    await reviewChanges(ui)
    await checkCustomization(ui)
    await checkAgentControls(ui)
    await checkPlanMode(ui)
    await checkRetries(ui)
    await checkScrolling(ui)
    assert.deepEqual(pageErrors, [])
  } catch (e) {
    console.error(pageErrors)
    console.error((await page.locator('body').innerText()).slice(0, 1200))
    throw e
  }
})

async function configureConnection({ app, page, click, server }) {
  await page.locator('textarea').waitFor()
  const version = await app.evaluate(({ app }) => app.getVersion())
  await page
    .locator('.brand')
    .getByText('v' + version, { exact: true })
    .waitFor()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/home.png' })
  await click('Set up model')
  await page.getByPlaceholder('https://server.example/v1').fill(server.url)
  await click('Add header')
  await page.getByPlaceholder('Header name').fill('X-Tenant')
  await page.getByPlaceholder('Header value').fill('incorrect')
  await page
    .locator('dialog')
    .getByText(/HTTP 401/)
    .waitFor()
  await page.getByPlaceholder('Model ID').fill('manual')
  await page.getByPlaceholder('Header value').fill('alpha-private')
  await page.getByPlaceholder('Optional').fill('dummy')
  await page.getByText('2 models available').waitFor()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/settings.png' })
  assert.equal(await page.getByPlaceholder('Model ID').inputValue(), 'manual')
  await page.getByTitle('Use test for Act').click()
  assert.equal(await page.getByPlaceholder('Model ID').inputValue(), 'test')
  await page.getByPlaceholder('Same as Act').focus()
  await page.getByTitle('Use other for Plan').click()
  assert.equal(await page.getByPlaceholder('Same as Act').inputValue(), 'other')
  await page.getByText('Advanced model settings').click()
  await page.getByLabel('Temperature').fill('0.42')
  await page.getByLabel('Context window (tokens)').fill('32000')
  await page.getByLabel('Max output tokens').fill('1234')
  await page.getByLabel('Reasoning effort').selectOption({ label: 'high' })
  await page.getByLabel('Context compaction').selectOption({ label: 'Basic · trim older context' })
  await page.locator('dialog .advanced').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/advanced.png' })
  await page.getByRole('checkbox').check()
  await click('Save settings')
  await page.locator('dialog').waitFor({ state: 'detached' })
  const dataDir = await app.evaluate(({ app }) => app.getPath('userData'))
  assert.doesNotMatch(await readFile(join(dataDir, 'settings.json'), 'utf8'), /dummy|alpha-private/)
  const previous = server.models.length
  server.failDiscovery(1)
  await click('Settings')
  await page
    .locator('dialog')
    .getByText(/Retrying 1 of 3/)
    .waitFor()
  await page.getByText('2 models available').waitFor()
  assert.equal(server.models.length - previous, 2)
  assert.equal(await page.getByLabel('Temperature').inputValue(), '0.42')
  assert.equal(server.models.at(-1)['x-tenant'], 'alpha-private')
  await click('Save settings')
}
async function exerciseTerminal({ page, click, folder }) {
  await click('Open folder')
  await page.getByTitle('Toggle terminal').click()
  await page.locator('.xterm-helper-textarea').waitFor()
  await page.keyboard.type('echo terminal-ready > probe.txt')
  await page.keyboard.press('Enter')
  for (let i = 0; i < 60; i++) {
    if ((await readFile(join(folder, 'probe.txt'), 'utf8').catch(() => '')).includes('terminal-ready'))
      break
    await delay(100)
  }
  assert.match(await readFile(join(folder, 'probe.txt'), 'utf8'), /terminal-ready/)
  await page.keyboard.type('echo second-line')
  await page.keyboard.press('Enter')
  await delay(200)
  await click('Add output to chat')
  assert.match(await page.locator('.box textarea').inputValue(), /terminal-ready[\s\S]*second-line/)
  await page.locator('.box textarea').fill('')
  await page.getByTitle('End shell').click()
}
async function editDocument({ app, page, click, folder, git }) {
  await click('Files')
  await click('hello.md')
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' world')
  await click('hello.md')
  await page.getByText('hello.md •').waitFor()
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  page.once('dialog', (dialog) => dialog.accept())
  await page.locator('main .crumb').click()
  await page.locator('main .crumb:enabled').waitFor()
  assert.equal(await page.locator('.editor .cm-content').innerText(), '# Hello world')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
  assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Hello world')
  await page.locator('.editor .cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('!')
  await page.getByText('hello.md •').waitFor()
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
  await click('Close editor')
  git('add', 'hello.md', 'probe.txt')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Second')
}
async function resumeConversation({ page, click, server }) {
  const title = 'Check the workspace and summarize all changes to the current branch'
  server.tool('run_commands', { commands: ['echo sandbox-test'] })
  await page.locator('textarea').fill(title)
  await click('Send')
  await click('Reject')
  await page.getByText('Hello developer', { exact: true }).first().waitFor()
  await click('New task')
  await page.keyboard.press('Control+k')
  const search = page.getByPlaceholder('Search tasks')
  await search.fill('no matching title')
  await page.getByText('No matching tasks').waitFor()
  await search.fill('  CHECK the WORKSPACE  ')
  const task = page.locator('.task').first()
  await task.hover()
  await task.locator('.delete').waitFor()
  assert.ok(await task.evaluate((el) => el.scrollWidth <= el.clientWidth), 'History row overflowed')
  await task.locator('.nav').click()
  await page.getByText('Hello developer', { exact: true }).first().waitFor()
  await page.locator('textarea').fill('Next question')
  await click('Send')
  await page.locator('article').nth(1).waitFor()
  assert.match(JSON.stringify(server.requests.at(-1).messages), /Check the workspace/)
}
async function reviewChanges({ page, click, folder, server }) {
  const requestEdit = () =>
    server.tool('editor', {
      path: join(folder, 'hello.md'),
      old_text: '# Hello world',
      new_text: '# Updated',
    })
  requestEdit()
  await page.locator('textarea').fill('Update the title')
  await click('Send')
  await page.getByText('Approve', { exact: true }).waitFor()
  server.fail(503, 1)
  await click('Approve')
  await page.locator('.issue[data-state="recovered"]').waitFor()
  assert.equal(await page.locator('.review').count(), 0)
  await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Updated')
  await writeFile(join(folder, 'scroll.txt'), lines('After'))
  await writeFile(join(folder, 'sparse.txt'), lines('Unchanged').replace('Unchanged 220', 'Edited 220'))
  await writeFile(join(folder, 'z-large.txt'), 'x'.repeat(2 * 1024 * 1024))
  const start = performance.now()
  await click('Checkpoints')
  await page.locator('.cm-mergeView').waitFor()
  console.log('Time to first diff (ms)', Math.round(performance.now() - start))
  const fileSelect = page.locator('.checkpoints select').last()
  await fileSelect.selectOption({ label: 'scroll.txt' })
  const diff = page.locator('.cm-mergeView')
  await diff.getByText('After 1', { exact: true }).waitFor()
  const bounds = await diff.boundingBox()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/diff.png' })
  const wheelDiff = async (side, delta) => {
    await page.mouse.move(bounds.x + bounds.width * side, bounds.y + bounds.height / 2)
    await page.mouse.wheel(0, delta)
  }
  await wheelDiff(0.75, 12000)
  await page.waitForFunction(() => document.querySelector('.cm-mergeView').scrollTop > 100)
  await diff.getByText('Before 400', { exact: true }).waitFor()
  await diff.getByText('After 400', { exact: true }).waitFor()
  await wheelDiff(0.25, -12000)
  await page.waitForFunction(() => document.querySelector('.cm-mergeView').scrollTop === 0)
  await fileSelect.selectOption({ label: 'sparse.txt' })
  await diff.getByText('Edited 220', { exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('.cm-mergeView').scrollTop > 100)
  await wheelDiff(0.25, -12000)
  await diff.getByText('Unchanged 1', { exact: true }).first().waitFor()
  await wheelDiff(0.75, 12000)
  await diff.getByText('Unchanged 400', { exact: true }).last().waitFor()
  await fileSelect.selectOption({ label: 'z-large.txt' })
  await page.locator('dialog').getByText('Preview omitted for files over 512 KiB.').waitFor()
  await fileSelect.selectOption({ label: 'hello.md' })
  await page.locator('.cm-mergeView').waitFor()
  await click('Restore workspace')
  await writeFile(join(folder, 'hello.md'), '# Updated during review')
  await click('Confirm restore')
  await page
    .locator('dialog')
    .getByText('Files changed during review. Check the latest comparison.')
    .waitFor()
  assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Updated during review')
  await click('Restore workspace')
  await click('Confirm restore')
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Hello world')
  requestEdit()
  await page.locator('textarea').fill('Cancel me')
  await click('Send')
  await page.getByText('Approve', { exact: true }).waitFor()
  await click('Stop')
  await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Hello world')
}
async function checkPlanMode({ page, click, server }) {
  const { requests, headers } = server
  await click('New task')
  await page.locator('.switch button').first().click()
  await page.locator('textarea').fill('Make a plan')
  await click('Send')
  await page.getByText('Hello developer', { exact: true }).first().waitFor()
  assert.equal(requests.at(-1).model, 'other')
  assert.ok(headers.every((h) => h.authorization === 'Bearer dummy'))
  assert.ok(
    !requests
      .at(-1)
      .tools?.some((tool) => ['run_commands', 'editor', 'apply_patch'].includes(tool.function.name)),
  )
  assert.ok(headers.every((h) => h['x-tenant'] === 'alpha-private'))
}
async function checkScrolling({ app, page, click, server }) {
  const requestLongCommand = () => server.tool('run_commands', { commands: ['echo ' + lines('Review')] })
  await click('New task')
  server.stream(['select me\n' + 'Line of output\n'.repeat(160), ...Array(45).fill('more text\n')], 45)
  await page.locator('.box textarea').fill('Generate a long response')
  await click('Send')
  const thread = page.locator('.thread')
  await page.locator('.stream').waitFor()
  await page.waitForFunction(() => document.querySelector('.thread').scrollTop > 100)
  const viewport = () => thread.evaluate((el) => [el.clientHeight, el.clientWidth, el.scrollTop])
  const initial = await viewport()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/stream.png' })
  await page.waitForFunction((start) => {
    const el = document.querySelector('.thread')
    return el.scrollTop > start + 60 && el.scrollHeight - el.scrollTop - el.clientHeight < 3
  }, initial[2])
  assert.deepEqual((await viewport()).slice(0, 2), initial.slice(0, 2))
  const readUp = async () => {
    await thread.hover()
    await page.mouse.wheel(0, -250)
    await page.getByTitle('Jump to latest').waitFor()
    return thread.evaluate((el) => el.scrollTop)
  }
  const top = await readUp()
  await waitForMoreText(page)
  assert.equal(await thread.evaluate((el) => el.scrollTop), top)
  await page.locator('.stream').evaluate((el) => {
    const range = document.createRange()
    range.setStart(el.firstChild, 0)
    range.setEnd(el.firstChild, 9)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await waitForMoreText(page)
  assert.equal(await page.evaluate(() => String(getSelection())), 'select me')
  await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => String(getSelection())), 'select me')
  await page.evaluate(() => getSelection().removeAllRanges())
  await click('Jump to latest')
  const atBottom = () =>
    page.waitForFunction(() => {
      const el = document.querySelector('.thread')
      return el.scrollHeight - el.scrollTop - el.clientHeight < 3
    })
  await atBottom()
  requestLongCommand()
  await page.locator('.switch button').last().click()
  await readUp()
  const before = await viewport()
  await page.locator('.box textarea').fill('Review a long command')
  await click('Send')
  await page.locator('.review').waitFor()
  assert.deepEqual(await viewport(), before)
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/approval.png' })
  await page.locator('.review pre').hover()
  await page.mouse.wheel(0, 500)
  await page.waitForFunction(() => document.querySelector('.review pre').scrollTop > 0)
  assert.deepEqual(await viewport(), before)
  await click('Reject')
  await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  assert.deepEqual(await viewport(), before)

  // At minimum window size, an approval with the terminal open should
  // still follow the latest response and leave both actions accessible.
  await click('Jump to latest')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(880, 620))
  await page.getByTitle('Toggle terminal').click()
  await page.locator('.xterm-helper-textarea').waitFor()
  await atBottom()
  const compact = (await viewport()).slice(0, 2)
  requestLongCommand()
  await page.locator('.box textarea').fill('Review again')
  await click('Send')
  await page.locator('.review').waitFor()
  await atBottom()
  assert.deepEqual((await viewport()).slice(0, 2), compact)
  await page.locator('.review pre').hover()
  await page.mouse.wheel(0, 500)
  await page.waitForFunction(() => document.querySelector('.review pre').scrollTop > 0)
  await page.mouse.wheel(0, -500)
  await page.waitForFunction(() => document.querySelector('.review pre').scrollTop === 0)
  assert.equal(await page.getByTitle('Jump to latest').count(), 0)
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/compact.png' })
  await click('Reject')
  await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  await atBottom()
  assert.deepEqual((await viewport()).slice(0, 2), compact)
}

async function waitForMoreText(page) {
  const length = await page.locator('.stream').evaluate((el) => el.textContent.length)
  await page.waitForFunction(
    (size) => document.querySelector('.stream')?.textContent.length > size,
    length,
  )
}

async function checkRetries({ page, click, server }) {
  const prompt = page.locator('.box textarea')
  const ready = () => page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  const send = async (text) => {
    await prompt.fill(text)
    await click('Send')
  }
  const pending = page.locator('.issue[data-state="retrying"]')
  const failed = page.locator('.issue[data-state="failed"]')

  await click('New task')
  let start = server.requests.length
  server.fail(429, 2, 0.5)
  const time = performance.now()
  await send('Recover after rate limiting')
  await pending.getByText(/1 of 3/).waitFor()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/retry.png' })
  await pending.getByText(/2 of 3/).waitFor()
  await ready()
  assert.ok(performance.now() - time >= 950)
  assert.equal(server.requests.length - start, 3)
  assert.equal(await page.locator('.user').count(), 1)
  assert.equal(await page.locator('.issue').count(), 1)
  await page
    .locator('.issue[data-state="recovered"]')
    .getByText(/HTTP 429/)
    .first()
    .waitFor()
  await page.getByText('Hello developer', { exact: true }).waitFor()

  start = server.requests.length
  server.fail(503, 4, 0.25, 'Service unavailable. Please try again later. dummy alpha-private')
  await send('Help me complete the migration')
  await pending.waitFor()
  await prompt.fill('draft in progress')
  await ready()
  assert.equal(server.requests.length - start, 4)
  assert.equal(await prompt.inputValue(), 'draft in progress')
  await failed.getByText(/continue/).waitFor()
  assert.match(await failed.textContent(), /503/)
  assert.doesNotMatch(await failed.textContent(), /dummy|alpha-private/)
  await failed.locator('summary').click()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/request-error.png' })
  await click('New task')
  await page.locator('.task .nav').filter({ hasText: 'Recover after rate limiting' }).click()
  await failed.getByText(/continue/).waitFor()
  assert.doesNotMatch(await page.locator('.thread').textContent(), /dummy|alpha-private/)
  await send('continue')
  await ready()
  assert.equal(server.requests.length - start, 5)
  assert.match(JSON.stringify(server.requests.at(-1).messages), /Help me complete the migration/)
  assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /alpha-private/)
  assert.equal(await page.locator('article').count(), 2)
  assert.equal(await failed.locator('p').count(), 0)

  await click('New task')
  server.fail(401, 1, 1, 'Check your credentials.')
  start = server.requests.length
  await send('Authentication check')
  await ready()
  assert.equal(server.requests.length - start, 1)
  assert.match(await failed.textContent(), /401/)

  await click('New task')
  server.fail(429, 1, 1)
  start = server.requests.length
  await send('Cancel during backoff')
  await pending.waitFor()
  await click('Stop')
  await ready()
  await page.locator('.issue[data-state="stopped"]').waitFor()
  await delay(1100)
  assert.equal(server.requests.length - start, 1)

  await click('New task')
  server.interrupt('Partial answer')
  start = server.requests.length
  await send('Keep partial output')
  await ready()
  await failed.getByText(/continue/).waitFor()
  await page.locator('article').getByText('Partial answer').waitFor()
  assert.equal(server.requests.length - start, 1)

  await click('New task')
  server.interrupt()
  start = server.requests.length
  await send('Recover after interruption')
  await pending.waitFor()
  await ready()
  assert.equal(server.requests.length - start, 2)
  await page.locator('.issue[data-state="recovered"]').waitFor()

  await click('New task')
  server.fail(0, 1)
  start = server.requests.length
  await send('Recover after a dropped connection')
  await pending.waitFor()
  await ready()
  assert.equal(server.requests.length - start, 2)
  await page.locator('.issue[data-state="recovered"]').waitFor()
}

async function checkAgentControls({ page, click, server }) {
  const prompt = page.locator('.box textarea')
  const ready = () => page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  const send = async (text) => {
    await prompt.fill(text)
    await click('Send')
  }
  const ask = async (text) => {
    server.tool('ask_question', {
      question: 'Where should the report go?',
      options: ['README', 'New document'],
    })
    await send(text)
    await page.locator('.question').waitFor()
  }
  await click('New task')
  await ask('Prepare a report')
  const request = server.requests.at(-1)
  assert.ok(request.tools.some((t) => t.function.name === 'ask_question'))
  assert.equal(request.temperature, 0.42)
  assert.equal(request.max_tokens, 1234)
  assert.equal(request.reasoning_effort, 'high')
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/question.png' })
  await click('Context usage')
  await page.keyboard.press('Escape')
  await page.locator('.question').waitFor()
  await click('New document')
  await ready()
  assert.ok(
    server.requests.at(-1).messages.some((m) => m.role === 'tool' && m.content === 'New document'),
  )
  await click('Context usage')
  const usage = page.locator('#context-usage')
  await usage.waitFor()
  assert.match(await usage.innerText(), /1,600\s+3,200/)
  assert.match(await page.getByLabel('Context usage').innerText(), /5%/)
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/usage.png' })
  await page.keyboard.press('Escape')
  await click('New task')
  await page.locator('.task .nav').filter({ hasText: 'Prepare a report' }).click()
  await page.locator('.question-text').waitFor()
  assert.doesNotMatch(await page.locator('.thread').innerText(), /hook_context/)
  assert.match(await page.getByLabel('Context usage').innerText(), /5%/)
  await ask('Pick another location')
  await prompt.fill('my unsent draft')
  await page.getByLabel('Custom answer').fill('docs/notes.md')
  await page.getByLabel('Custom answer').press('Enter')
  await ready()
  assert.ok(
    server.requests.at(-1).messages.some((m) => m.role === 'tool' && m.content === 'docs/notes.md'),
  )
  assert.equal(await prompt.inputValue(), 'my unsent draft')
  await ask('Cancel question')
  const count = server.requests.length
  await click('Stop')
  await ready()
  assert.equal(server.requests.length, count)
  assert.equal(await page.locator('.question').count(), 0)
  await click('New task')
  server.tool('run_commands', { commands: ['echo step-one; sleep 1; echo step-two >&2; sleep 1'] })
  await send('Show live progress')
  await click('Approve')
  const live = page.locator('.live pre')
  await live.getByText('step-one').waitFor()
  assert.doesNotMatch(await live.innerText(), /step-two/)
  await live.getByText(/step-two/).waitFor()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/live.png' })
  await ready()
  assert.equal(await live.count(), 0)
  await page.locator('summary time').waitFor()
  await page.locator('summary').filter({ hasText: 'Command output' }).click()
  await page
    .locator('details[open] pre')
    .getByText(/step-two/)
    .waitFor()
  await click('New task')
  server.stream(['alpha '.repeat(19000)], 0)
  await send('Fill the context window')
  await ready()
  await send('Summarize')
  await ready()
  await page.getByText('Context compacted', { exact: true }).waitFor()
  await click('Context usage')
  await usage.getByText(/Last compacted/).waitFor()
  await page.keyboard.press('Escape')
  await click('New task')
  await page.locator('.task .nav').filter({ hasText: 'Fill the context window' }).click()
  await page.locator('.thread .user').first().waitFor()
  await click('Context usage')
  await usage.getByText(/Last compacted/).waitFor()
  await page.keyboard.press('Escape')
  await send('Continue from compacted history')
  await ready()
  assert.match(JSON.stringify(server.requests.at(-1).messages), /Continue from compacted history/)
  assert.equal(await page.locator('.issue').count(), 0)

  await click('New task')
  await click('Settings')
  await page.getByText('Advanced model settings').click()
  await page.getByLabel('Context compaction').selectOption({ label: 'Agentic · summarize with a model' })
  await page.getByLabel('Recent tokens to preserve').fill('10')
  await page.getByLabel('Summary model ID').fill('summary')
  await page.getByLabel('Summary context window (tokens)').fill('64000')
  await click('Save settings')
  server.stream(['bravo '.repeat(15000)], 0)
  await send('Create material for a summary')
  await ready()
  await send('Use the summary')
  await ready()
  await page.getByText('Context compacted', { exact: true }).waitFor()
  assert.equal(server.requests.at(-2).model, 'summary')
  assert.equal(server.headers.at(-2)['x-tenant'], 'alpha-private')
  assert.equal(server.requests.at(-1).model, 'test')
  assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /bravo bravo/)
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/compaction.png' })
}

async function checkCustomization({ app, page, click, server }) {
  const prompt = page.locator('.box textarea')
  const ready = () => page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  const confirm = () => page.once('dialog', (d) => d.accept())
  const selectEntry = (name) => page.locator('.customize .item').filter({ hasText: name }).click()
  await click('New task')
  await prompt.fill('for this project')
  const [customize, settings] = await page
    .locator('aside nav button')
    .evaluateAll((buttons) =>
      buttons.map((button) => [
        button.querySelector('svg').getBoundingClientRect().left,
        button.querySelector('kbd').getBoundingClientRect().right,
      ]),
    )
  assert.deepEqual(customize, settings)
  await page.keyboard.press('Control+.')
  await click('Add server')
  await page.getByLabel('Transport').selectOption({ label: 'Streamable HTTP' })
  await page.getByLabel('Server name').fill('builds')
  await page.getByLabel('Server URL').fill(new URL('/mcp', server.url).href)
  await click('Add header')
  await page.getByPlaceholder('Header name').fill('X-Fixture')
  await page.getByPlaceholder('Value', { exact: true }).fill('mcp-private')
  await click('Test connection')
  await page.getByText('Connected · 1 tool').waitFor()
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/mcp.png' })
  await click('Save server')
  await page.getByText('builds', { exact: true }).waitFor()
  const dir = await app.evaluate(({ app }) => app.getPath('userData'))
  assert.doesNotMatch(await readFile(join(dir, 'settings.json'), 'utf8'), /mcp-private/)
  for (const [kind, name, content] of [
    ['rule', 'style-guide', 'Follow convention alpha-92'],
    ['skill', 'audit', '---\ndescription: Check documentation\n---\n\nCheck glossary'],
    ['workflow', 'release-review', 'Check release omega-23'],
  ]) {
    await click(kind[0].toUpperCase() + kind.slice(1) + 's')
    await click('New ' + kind)
    await page.getByLabel('File name').fill(name)
    await page.getByLabel('Markdown').fill(content)
    if (kind === 'workflow' && process.env.CAPTURE)
      await page.screenshot({ path: 'release/workflow.png' })
    await click('Save ' + kind)
    await page.locator('.customize .item').filter({ hasText: name }).waitFor()
  }
  await click('/release-review')
  assert.equal(await prompt.inputValue(), '/release-review for this project')
  await click('Send')
  await ready()
  const request = server.requests.at(-1)
  assert.match(JSON.stringify(request.messages), /Check release omega-23/)
  assert.match(JSON.stringify(request.messages), /Follow convention alpha-92/)
  assert.match(request.tools.find((t) => t.function.name === 'skills').function.description, /audit/)
  assert.doesNotMatch(JSON.stringify(request), /mcp-private/)
  const findTool = () => server.requests.at(-1).tools.find((t) => t.function.name.includes('lookup'))
  const tool = findTool()
  assert.ok(tool, request.tools.map((t) => t.function.name).join(' '))
  server.tool(tool.function.name, {})
  await prompt.fill('Use the server')
  await click('Send')
  await click('Approve')
  await ready()
  assert.match(JSON.stringify(server.requests.at(-1).messages), /fixture-build-92/)
  server.tool('skills', { skill: 'audit' })
  await prompt.fill('Load the audit skill')
  await click('Send')
  await page
    .getByRole('button', { name: /^(Approve|Send)$/ })
    .first()
    .waitFor()
  if (await page.getByRole('button', { name: 'Approve', exact: true }).isVisible())
    await click('Approve')
  await ready()
  assert.match(JSON.stringify(server.requests.at(-1).messages), /Check glossary/)
  await click('Customize')
  await click('Disable builds')
  await click('Rules')
  await selectEntry('style-guide')
  await click('Disable')
  await page.getByText('Workspace · Disabled').waitFor()
  await click('Close customization')
  await click('New task')
  await prompt.fill('After disabling')
  await click('Send')
  await ready()
  assert.equal(findTool(), undefined)
  assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /Follow convention alpha-92/)
  await click('Customize')
  confirm()
  await click('Remove builds')
  await page.getByText('No MCP servers yet').waitFor()
  for (const [kind, name] of [
    ['rule', 'style-guide'],
    ['skill', 'audit'],
    ['workflow', 'release-review'],
  ]) {
    await click(kind[0].toUpperCase() + kind.slice(1) + 's')
    await selectEntry(name)
    confirm()
    await click('Delete ' + kind)
    await page.getByText('No ' + kind + 's found').waitFor()
  }
  await click('Close customization')
}

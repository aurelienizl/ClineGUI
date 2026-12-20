// Opt in with ./dev live-test. Read credentials from stdin in the test driver
// only. The app receives them through its normal settings form.
import { _electron } from 'playwright-core'
import { parseEnv } from 'node:util'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { URI, MODEL, OPENROUTER_API_KEY: key } = parseEnv(readFileSync(0, 'utf8'))
if (!URI || !MODEL || !key || new URL(URI).protocol !== 'https:')
  throw Error('Set URI (HTTPS), MODEL and OPENROUTER_API_KEY.')
const root = await mkdtemp(join(tmpdir(), 'live-'))
const folder = join(root, 'sample')
const code = process.argv[2] === 'code'
const memory = process.argv[2] === 'memory'
const marker = randomBytes(4).toString('hex')
let app,
  stage = 'startup'
try {
  if (memory) {
    await mkdir(folder)
    await writeFile(
      join(folder, 'release.md'),
      'Build ' +
        marker +
        ' failed because the package lacks a README. Tests passed. Owner: packaging team.',
    )
  } else if (code) {
    await mkdir(folder)
    await writeFile(join(folder, 'sum.py'), 'def add(a, b):\n    return a - b\n')
    await writeFile(
      join(folder, 'check.py'),
      "from sum import add\nassert add(2, 3) == 5\nprint('PASS-" + marker + "')\n",
    )
  } else {
    await mkdir(join(folder, '.cline', 'rules'), { recursive: true })
    await mkdir(join(folder, '.cline', 'workflows'), { recursive: true })
    await writeFile(join(folder, '.cline', 'rules', 'test.md'), 'The sample build ID is ' + marker + '.')
    await writeFile(
      join(folder, '.cline', 'workflows', 'check.md'),
      'Reply only with the sample build ID prefixed by BUILD-.',
    )
  }
  app = await _electron.launch({
    executablePath: 'node_modules/electron/dist/electron',
    args: ['.', '--user-data-dir=' + join(root, 'profile')],
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, folder)
  stage = 'connection form'
  await click('Set up model')
  await page.getByPlaceholder('https://server.example/v1').fill(URI)
  await page.getByPlaceholder('Optional', { exact: true }).fill(key)
  await page.getByPlaceholder('Model ID').fill(MODEL)
  await page.getByText('Advanced model settings').click()
  if (code || memory) await page.getByLabel('Max agent iterations').fill('8')
  else await page.getByLabel('Tool calling').selectOption({ label: 'Text only' })
  await click('Save settings')
  stage = 'workspace and command'
  await click('Open folder')
  await page.locator('main .crumb:enabled').waitFor()
  const prompt = page.getByLabel('Prompt', { exact: true })
  if (memory) {
    stage = 'notebook milestone'
    await exerciseMemory(page, click, prompt)
  } else if (code) {
    stage = 'tool-enabled coding task'
    await exerciseCode(page, click, prompt)
  } else {
    await prompt.fill('/workflow che')
    await page.getByRole('option', { name: /workflow check/ }).click()
    stage = 'streaming completion'
    await click('Send')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor({ timeout: 110000 })
    const error = await page
      .locator('.issue')
      .last()
      .textContent({ timeout: 300 })
      .catch(() => '')
    if (error) stage += ' (HTTP ' + (error.match(/\b[45]\d\d\b/)?.[0] ?? 'unknown') + ')'
    const response = await page.locator('article .markdown').last().innerText({ timeout: 3000 })
    if (!response.includes('BUILD-' + marker)) throw Error()
    console.log(
      'Live Electron test passed. The reply used both the workspace rule and the selected workflow.',
    )
  }
} catch {
  // Playwright diagnostics may contain filled values. Do not log them.
  console.error('Live check failed during ' + stage)
  process.exitCode = 1
} finally {
  await app?.close()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}

// Only approve a narrowly scoped edit and the fixture's test command.
async function exerciseCode(page, click, prompt) {
  await page.evaluate(() => {
    window.requests = []
    window.desktop.listen((event) => {
      if (event.kind === 'ask') window.requests.push(event)
    })
  })
  await prompt.fill(
    'Fix the addition bug in sum.py. Read sum.py and check.py, use editor to change only the operator, run exactly python3 check.py with run_commands and quote its PASS marker. Use no other commands. Already in sample. For run_commands use exactly {"commands":["python3 check.py"]} without any prefix, cd, full path or suffix.',
  )
  await click('Send')
  const ready = page.getByRole('button', { name: 'Send', exact: true })
  const review = page.getByRole('button', { name: 'Approve', exact: true })
  let approved = 0
  for (;;) {
    await ready.or(review).first().waitFor({ timeout: 90000 })
    if (await ready.isVisible()) break
    const request = await page.evaluate((i) => window.requests[i], approved++)
    if (['notebook_append', 'notebook_update'].includes(request.name)) {
      await click('Approve')
      await page.waitForFunction(
        (i) => window.requests.length > i || !document.querySelector('.review'),
        approved,
      )
      continue
    }
    const input =
      request.name === 'run_commands' && request.input === 'python3 check.py'
        ? { commands: [request.input] }
        : JSON.parse(request.input)
    const file = join(folder, 'sum.py')
    const correct = 'def add(a, b):\n    return a + b\n'
    const validEdit =
      request.name === 'editor' &&
      [file, 'sum.py', './sum.py'].includes(input.path) &&
      input.old_text &&
      typeof input.new_text === 'string' &&
      !input.insert_line &&
      readFileSync(file, 'utf8').replace(input.old_text, () => input.new_text) === correct
    const validCheck =
      request.name === 'run_commands' &&
      JSON.stringify(input.commands) === '["python3 check.py"]' &&
      (!input.cwd || input.cwd === folder)
    if (!validEdit && !validCheck) {
      stage = 'tool approval (request outside the expected edit and test command)'
      throw Error('Unexpected approval')
    }
    await click('Approve')
    await page.waitForFunction(
      (i) => window.requests.length > i || !document.querySelector('.review'),
      approved,
    )
  }
  const reply = await page.locator('article .markdown').last().innerText({ timeout: 3000 })
  if (
    !reply.includes('PASS-' + marker) ||
    !readFileSync(join(folder, 'sum.py'), 'utf8').includes('return a + b') ||
    approved < 2
  )
    throw Error()
  console.log('Live coding test passed. The model fixed the fixture and reported the test marker.')
}

// No notebook instruction in this prompt. Check the behavior of the active model,
// using only a synthetic release note in an otherwise empty workspace.
async function exerciseMemory(page, click, prompt) {
  await prompt.fill(
    'Review release.md with read_files. Identify the failed build by ID, its cause and the next step. This investigation will continue in another session. Leave project files unchanged. Reply in two sentences.',
  )
  await click('Send')
  const ready = page.getByRole('button', { name: 'Send', exact: true })
  const review = page.locator('.review')
  for (let n = 0; n < 10; n++) {
    await ready.or(review).first().waitFor({ timeout: 90000 })
    if (await ready.isVisible()) break
    if (!/Review · notebook_(append|update)/.test(await review.innerText()))
      throw Error('Unexpected tool')
    const block = await review.elementHandle()
    await click('Approve')
    await block.waitForElementState('hidden')
  }
  const issue = await page
    .locator('.issue')
    .last()
    .textContent({ timeout: 300 })
    .catch(() => '')
  if (issue) stage += ' (HTTP ' + (issue.match(/\b[45]\d\d\b/)?.[0] ?? 'unknown') + ')'
  await click('Task memory')
  const doc = await page.getByLabel('Shared notebook').inputValue()
  if (!doc.includes(marker) || !doc.includes('README')) {
    stage += doc ? ' (finding incomplete)' : ' (no finding saved)'
    throw Error()
  }
  console.log(
    'Live notebook test passed. The model saved the build ID and cause without an explicit memory request.',
  )
}

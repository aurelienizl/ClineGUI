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
const marker = randomBytes(4).toString('hex')
let app,
  stage = 'startup'
try {
  await mkdir(join(folder, '.cline', 'rules'), { recursive: true })
  await mkdir(join(folder, '.cline', 'workflows'), { recursive: true })
  await writeFile(join(folder, '.cline', 'rules', 'test.md'), 'The sample build ID is ' + marker + '.')
  await writeFile(
    join(folder, '.cline', 'workflows', 'check.md'),
    'Reply only with the sample build ID prefixed by BUILD-.',
  )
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
  await page.getByLabel('Tool calling').selectOption({ label: 'Text only' })
  await click('Save settings')
  stage = 'workspace and command'
  await click('Open folder')
  await page.locator('main .crumb:enabled').waitFor()
  const prompt = page.getByLabel('Prompt', { exact: true })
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
} catch {
  // Playwright diagnostics may contain filled values. Do not log them.
  console.error('Live check failed during ' + stage)
  process.exitCode = 1
} finally {
  await app?.close()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}

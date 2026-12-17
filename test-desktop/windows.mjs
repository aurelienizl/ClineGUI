import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { startModelServer } from './model-server.mjs'
import pkg from '../package.json' with { type: 'json' }

test(
  'installed Windows app starts, loads a workflow and streams a model reply',
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'Cline GUI-'))
    const folder = join(root, 'équipe')
    const server = await startModelServer(t)
    let app
    t.after(async () => {
      await app?.close()
      await rm(root, { recursive: true, force: true, maxRetries: 5 })
    })
    await mkdir(join(folder, '.cline', 'workflows'), { recursive: true })
    await writeFile(join(folder, '.cline', 'workflows', 'check.md'), 'Check the installed runtime.')
    app = await _electron.launch({
      executablePath: process.env.GUI_BINARY,
      args: ['--user-data-dir=' + join(root, 'profile')],
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, folder)
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
    await page
      .locator('.brand')
      .getByText('v' + pkg.version, { exact: true })
      .waitFor()
    await click('Set up model')
    await page.getByPlaceholder('https://server.example/v1').fill(server.url)
    await page.getByPlaceholder('Model ID').fill('test')
    await click('Save settings')
    await click('Open folder')
    await page.locator('main .crumb:enabled').waitFor()
    await page.getByLabel('Prompt', { exact: true }).fill('/workflow ch')
    await page.getByRole('option', { name: /workflow check/ }).click()
    await click('Send')
    await page.getByText('Hello developer', { exact: true }).waitFor()
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Check the installed runtime/)
    const request = server.requests.at(-1)
    assert.match(JSON.stringify(request.messages), /Preserve unrelated work/)
    const ssh = request.tools.find((t) => t.function.name.endsWith('__ssh_exec'))
    assert.ok(ssh)
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    server.tool(ssh.function.name, { host: '-invalid', command: 'hostname' })
    await page.getByLabel('Prompt', { exact: true }).fill('Check remote identity')
    await click('Send')
    await click('Approve')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    assert.match(
      server.requests.at(-1).messages.findLast((m) => m.role === 'tool').content,
      /Specify an SSH alias/,
    )
    server.fail(401, 1)
    await page.getByRole('button', { name: 'Edit message' }).last().click()
    await page.getByLabel('Prompt', { exact: true }).fill('Revised request')
    await click('Resend')
    await click('Retry')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    const resumed = server.requests.at(-1).messages
    assert.equal(resumed.at(-1).content, 'continue')
    assert.ok(resumed.some((m) => m.content === 'Revised request'))
    assert.ok(!resumed.some((m) => m.content === 'Check remote identity'))
    await click('Task notebook')
    await page.getByLabel('Task instructions').fill('Windows task marker 381')
    await click('Add entry')
    await page.getByLabel('Entry key').fill('Windows build')
    await page.getByLabel('Entry value').fill('fixture-24601')
    await click('SSH password')
    await page.getByLabel('SSH destination').fill('dev@sample')
    await page.getByLabel('SSH password value').fill('win-password-fixture-243')
    await click('Save notes')
    await page.getByRole('dialog', { name: 'Task notebook' }).waitFor({ state: 'hidden' })
    server.tool('job_start', { command: 'Write-Output "job-proof"; Start-Sleep 40' })
    await page.getByLabel('Prompt', { exact: true }).fill('Start job')
    await click('Send')
    await click('Approve')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Windows task marker 381/)
    assert.match(JSON.stringify(server.requests.at(-1).messages), /fixture-24601/)
    assert.doesNotMatch(JSON.stringify(server.requests), /win-password-fixture-243/)
    await click('Task notebook')
    assert.equal(await page.getByLabel('SSH password value').inputValue(), '')
    assert.match(await page.getByLabel('SSH password value').getAttribute('placeholder'), /Saved/)
    await click('Close notebook')
    await click('Jobs and output')
    await page.locator('dialog pre').filter({ hasText: 'job-proof' }).waitFor()
    await click('Stop job')
    await page
      .locator('dialog .entries')
      .getByText(/stopped/)
      .waitFor()
    await click('Close jobs')
    await page.getByTitle('Toggle terminal').click()
    await page.locator('.xterm-helper-textarea').waitFor()
    await page.keyboard.type('Set-Content -Path proof.txt -Value terminal-ready')
    await page.keyboard.press('Enter')
    for (let n = 0; n < 100; n++) {
      if ((await readFile(join(folder, 'proof.txt'), 'utf8').catch(() => '')).includes('terminal-ready'))
        return
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    assert.fail('PowerShell did not create its marker in the workspace')
  },
)

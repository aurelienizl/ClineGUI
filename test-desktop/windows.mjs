import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPdfPreview } from './pdf.mjs'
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
    const profile = join(root, 'profile')
    await mkdir(profile)
    await writeFile(join(profile, 'settings.json'), 'unversioned profile')
    app = await _electron.launch({
      executablePath: process.env.GUI_BINARY,
      args: ['--user-data-dir=' + profile, '--host-resolver-rules=MAP api.github.com ~NOTFOUND'],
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
    assert.equal(await readFile(join(profile, 'profile-version'), 'utf8'), pkg.version)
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
    assert.ok(request.tools.some((t) => t.function.name === 'typst__search'))
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    server.tool('typst__search', { query: 'table.header' })
    await page.getByLabel('Prompt', { exact: true }).fill('Find the header reference')
    await click('Send')
    await click('Approve')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    assert.match(
      server.requests.at(-1).messages.findLast((m) => m.role === 'tool').content,
      /model\/table#definitions-header/,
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
    assert.ok(!resumed.some((m) => m.content === 'Find the header reference'))
    await click('Task memory')
    await page.locator('dialog summary').first().click()
    await page.getByLabel('Task instructions').fill('Windows task marker 381')
    await click('Variables 0')
    await click('Add variable')
    await page.getByLabel('Variable name').fill('WINDOWS_BUILD')
    await page.getByLabel('Variable value').fill('fixture-24601')
    await click('Save changes')
    await page.getByRole('dialog', { name: 'Task memory' }).waitFor({ state: 'hidden' })
    server.tool('job_start', { command: 'Write-Output "job-proof-{{WINDOWS_BUILD}}"; Start-Sleep 40' })
    await page.getByLabel('Prompt', { exact: true }).fill('Start job')
    await click('Send')
    await click('Approve')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Windows task marker 381/)
    assert.match(JSON.stringify(server.requests.at(-1).messages), /fixture-24601/)
    await click('Task memory')
    await click('Variables 1')
    assert.equal(await page.getByLabel('Variable value').inputValue(), 'fixture-24601')
    await click('Close task memory')
    await click('Jobs and output')
    await page.locator('dialog pre').filter({ hasText: 'job-proof-fixture-24601' }).waitFor()
    await click('Stop job')
    await page
      .locator('dialog .entries')
      .getByText(/stopped/)
      .waitFor()
    await click('Close jobs')
    server.tool('spawn_agent', { task: 'Describe the workspace', systemPrompt: 'Review documentation.' })
    await page.getByLabel('Prompt', { exact: true }).fill('Delegate a review')
    await click('Send')
    await click('Approve')
    await page.locator('.agent[data-state="Complete"]').waitFor()
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    assert.match(JSON.stringify(server.requests.at(-2).messages), /Windows task marker 381/)
    await writeFile(join(folder, 'équipe.typ'), '= Local report\n\nExample')
    server.tool('run_commands', {
      commands: [
        'Get-Command d2,pdfcpu,typst,yq -ErrorAction Stop | Select-Object -ExpandProperty Source; typst compile équipe.typ équipe.pdf; typst compile équipe.typ équipe.png',
      ],
    })
    await page.getByLabel('Prompt', { exact: true }).fill('Compile the document')
    await click('Send')
    await click('Approve')
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    assert.equal((await readFile(join(folder, 'équipe.pdf'))).subarray(0, 5).toString(), '%PDF-')
    const output = server.requests.at(-1).messages.findLast((m) => m.role === 'tool').content
    for (const name of ['d2', 'pdfcpu', 'typst', 'yq'])
      assert.ok(
        output
          .replaceAll('\\', '/')
          .replaceAll(/\/+/g, '/')
          .includes('/defaults/cli/' + name + '.exe'),
      )
    server.stream(
      ['[Open PDF](équipe.pdf) [Open image](équipe.png) [Edit the source](équipe.typ#L3)'],
      0,
    )
    await page.getByLabel('Prompt', { exact: true }).fill('Link the report')
    await click('Send')
    await click('Open PDF')
    await checkPdfPreview(app, page, 'équipe.pdf')
    await click('Open image')
    await page
      .getByRole('dialog', { name: 'Image preview' })
      .locator('img')
      .evaluate((img) => img.decode())
    await click('Close preview')
    await click('Edit the source')
    await page.getByText('Ln 3, Col 1', { exact: true }).waitFor()
    await click('Close editor')
    await click('Open terminal')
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

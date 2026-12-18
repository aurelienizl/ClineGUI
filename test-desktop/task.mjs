import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { desktop } from './fixture.mjs'

const result = (server) => server.requests.at(-1).messages.findLast((m) => m.role === 'tool')?.content
desktop(
  'shared Markdown, task variables, credentials and pins',
  async ({ click, page, send, server, ready, restart, library }) => {
    const save = async () => {
      await click('Save changes')
      await page.getByRole('dialog', { name: 'Task memory' }).waitFor({ state: 'hidden' })
    }
    const password = 'testOnly-PASS-482'
    await click('Task memory')
    await page.locator('dialog summary').first().click()
    await page.getByLabel('Task instructions').fill('Always use UTC-4321')
    const doc = page.getByLabel('Shared notebook')
    await doc.fill('## Findings\nUbuntu 24.04')
    await click('Variables & secrets 0')
    await click('Add variable')
    await page.getByLabel('Variable name').fill('HOST')
    await page.getByLabel('Variable value').fill('staging')
    await click('Add secret')
    await page.getByLabel('Secret name').fill('SSH_PASSWORD')
    await page.getByLabel('SSH destination').fill('alice@staging')
    await page.getByLabel('Secret value').fill(password)
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/values.png' })
    await save()
    server.tool('notebook_append', { text: '## Build status\nTests passed' })
    await send('Keep these findings')
    await click('Approve')
    await ready()
    const request = () => JSON.stringify(server.requests.at(-1))
    assert.match(request(), /UTC-4321/)
    assert.match(request(), /alice@staging/)
    assert.match(request(), /24\.04/)
    assert.match(result(server), /saved/)
    await click('Pin response to notebook')
    assert.match(await doc.inputValue(), /Tests passed.*Hello developer/s)
    await doc.fill((await doc.inputValue()).replace('Tests passed', 'Verified on Linux'))
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/notebook.png' })
    await click('Variables & secrets 2')
    assert.equal(await page.getByLabel('Secret value').inputValue(), '')
    await page.getByLabel('Search values').fill('HOST')
    assert.equal(await page.getByLabel('Secret value').count(), 0)
    await save()
    server.tool('notebook_read', {})
    await send('Recall')
    await ready()
    assert.match(result(server), /Verified on Linux/)
    const ssh = server.requests.at(-1).tools.find((t) => t.function.name.endsWith('__ssh_exec')).function
    assert.ok(ssh.parameters.properties.password)
    server.tool(ssh.name, { host: 'alice@{{HOST}}', port: 22, password: '{{SSH_PASSWORD}}' })
    await send('Use SSH')
    const preview = await page.locator('.review pre').innerText()
    assert.match(preview, /alice@staging/)
    assert.match(preview, /SSH_PASSWORD/)
    assert.ok(!preview.includes(password))
    await click('Reject')
    await ready()
    assert.ok(!JSON.stringify(server.requests).includes(password))
    const dir = join(library, 'task-data')
    const [task] = await readdir(dir)
    assert.ok(!(await readFile(join(dir, task, 'memory.json'), 'utf8')).includes(password))
    await click('New task')
    await send('Check isolation')
    await ready()
    assert.doesNotMatch(request(), /alice@staging|UTC-4321|Verified on Linux/)
    const reopened = await restart()
    await reopened.locator('.task .nav').filter({ hasText: 'Keep these findings' }).click()
    await reopened.locator('article').first().waitFor()
    await reopened.getByTitle('Task memory').click()
    assert.match(await reopened.getByLabel('Shared notebook').inputValue(), /Verified on Linux/)
    await reopened.getByRole('button', { name: 'Variables & secrets 2' }).click()
    assert.equal(await reopened.getByLabel('Variable value').inputValue(), 'staging')
    await reopened.getByRole('button', { name: 'Remove variable HOST' }).click()
    assert.equal(await reopened.getByLabel('Variable value').count(), 0)
  },
)

desktop(
  'approved variable changes expand in commands and jobs',
  async ({ page, click, send, ready, server }) => {
    server.tool('variable_set', { name: 'LABEL', value: 'smoke-482' })
    await send('Set variable')
    await click('Approve')
    await ready()
    for (const [name, input] of [
      ['run_commands', { commands: ['echo {{LABEL}}'] }],
      ['job_start', { command: 'echo {{LABEL}}' }],
    ]) {
      server.tool(name, input)
      await send(name)
      assert.match(await page.locator('.review pre').innerText(), /echo smoke-482/)
      await click('Approve')
      await ready()
      if (name === 'run_commands') assert.match(result(server), /smoke-482/)
    }
    await click('Jobs and output')
    await page.locator('dialog pre').filter({ hasText: 'smoke-482' }).waitFor()
  },
)
desktop(
  'local jobs stay alive after a turn, support paging and cancellation',
  async ({ click, page, send, server, ready }) => {
    server.tool('job_start', { command: 'echo running-123; sleep 40' })
    await send('Run in background')
    await click('Approve')
    await ready()
    const id = result(server)?.match(/[0-9a-f]{32}/)?.[0]
    assert.ok(id, result(server))
    await click('Jobs and output')
    await page.locator('dialog pre').filter({ hasText: 'running-123' }).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/jobs.png' })
    await click('Close jobs')
    server.tool('read_output', { id })
    await send('Read first bytes')
    await ready()
    assert.match(result(server), /running-123/)
    await click('Jobs and output')
    await click('Stop job')
    await page
      .locator('dialog .entries')
      .getByText(/stopped/)
      .waitFor()
    await click('Close jobs')
    server.tool('job_status', {})
    await send('Status')
    await ready()
    assert.match(result(server), /stopped/)
  },
)
desktop(
  'large command results are available across turns without flooding context',
  async ({ click, page, send, server, ready, folder }) => {
    await writeFile(join(folder, 'large.txt'), 'a'.repeat(50000) + 'inspect-middle' + 'z'.repeat(50000))
    server.tool('run_commands', { commands: ['cat large.txt'] })
    await send('Produce lots of text')
    await click('Approve')
    await ready()
    const content = result(server)
    const id = content?.match(/Output ([a-f0-9]{32})/)?.[1]
    assert.ok(id, content?.slice(0, 200))
    assert.ok(content.length < 12500)
    await click('View saved output')
    await page.locator('dialog pre').waitFor()
    await click('Next page')
    await click('Latest output')
    await page.locator('dialog pre').filter({ hasText: 'zzzzzz' }).waitFor()
    await click('Close jobs')
    server.tool('read_output', { id, offset: 49990, length: 40 })
    await send('Check middle')
    await ready()
    assert.match(result(server), /inspect-middle/)
  },
)
desktop(
  'saved output links stay bound to the original result, including after deletion',
  async ({ page, click, send, ready, server, folder }) => {
    const prefix = 'a'.repeat(8191)
    const suffix = 'b'.repeat(8191)
    for (const [file, text] of [
      ['first', prefix + '😀' + suffix],
      ['second', 'another result'.repeat(1000)],
    ]) {
      await writeFile(join(folder, file), text)
      server.tool('run_commands', { commands: ['cat ' + file] })
      await send('Show ' + file)
      await click('Approve')
      await ready()
    }
    const viewer = page.getByRole('dialog', { name: 'Jobs and output' })
    const content = viewer.locator('pre')
    const open = () => click('View saved output')
    const remove = async () => {
      page.once('dialog', (dialog) => dialog.accept())
      await click('Remove output')
    }
    await open()
    await content.waitFor()
    const first = await content.textContent()
    await click('Next page')
    await content.filter({ hasText: 'bbbb' }).waitFor()
    await click('Previous page')
    await content.filter({ hasText: 'aaaa' }).waitFor()
    assert.equal(await content.textContent(), first)
    await click('Latest output')
    await content.filter({ hasText: 'bbbb' }).waitFor()
    assert.equal(await content.textContent(), '😀' + suffix)
    await click('Previous page')
    await content.filter({ hasText: 'aaaa' }).waitFor()
    const previous = await content.textContent()
    await click('Previous page')
    await page.waitForFunction(() => document.querySelector('[title="Previous page"]').disabled)
    assert.equal((await content.textContent()) + previous, prefix)
    await click('Next page')
    await content.filter({ hasText: 'aaaa' }).waitFor()
    await click('Next page')
    await content.filter({ hasText: 'bbbb' }).waitFor()
    assert.equal(await content.textContent(), '😀' + suffix)
    await remove()
    await viewer.locator('.entries button:only-child').waitFor()
    await click('Close jobs')
    await open()
    const missing = viewer.getByText('This saved output is no longer available.')
    await missing.waitFor()
    assert.equal(await content.count(), 0)
    await viewer.locator('.entries button').click()
    await content.filter({ hasText: 'another result' }).waitFor()
    await remove()
    await viewer.locator('.entries').waitFor({ state: 'hidden' })
    await click('Close jobs')
    await open()
    await missing.waitFor()
  },
)
desktop(
  'large built-in file results are paged before reaching the model',
  async ({ server, send, ready, folder }) => {
    await writeFile(join(folder, 'bulk.txt'), 'alpha beta gamma delta\n'.repeat(900))
    server.tool('read_files', { files: [{ path: 'bulk.txt' }] })
    await send('Read bulk')
    await ready()
    const value = result(server)
    assert.ok(
      value?.includes('[Output ') && value.length < 12500,
      value?.length + ' ' + value?.slice(0, 200),
    )
  },
)

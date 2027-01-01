import assert from 'node:assert/strict'
import { checkPdfPreview } from './pdf.mjs'
import { desktop } from './fixture.mjs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

desktop(
  'installer defaults and external stdio MCP tool',
  async ({ page, click, server, prompt, send, ready }) => {
    assert.equal(
      await page.locator('[title="Open files"], [title="Browse files to add context"]').count(),
      0,
    )
    await click('Customize')
    await page.getByRole('button', { name: 'Disable typst', exact: true }).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/starters.png' })
    await page.locator('.customize .item').getByText('typst', { exact: true }).click()
    assert.equal(await page.getByLabel('Transport').inputValue(), 'stdio')
    assert.match(await page.getByLabel('Executable').inputValue(), /typst-mcp(\.exe)?$/)
    await click('Test connection')
    await page.getByText('Connected · 2 tools').waitFor()
    await page.getByText('search · read-only', { exact: true }).waitFor()
    await click('Cancel')
    await click('Close customization')
    await prompt.fill('/skill typ')
    await page.getByRole('option', { name: /typst.*Write, debug/ }).click()
    await click('Send')
    await ready()
    const request = server.requests.at(-1)
    const names = request.tools.map((t) => t.function.name)
    for (const name of [
      'read_files',
      'search_codebase',
      'editor',
      'run_commands',
      'ask_question',
      'skills',
    ])
      assert.ok(names.includes(name), names.join(' '))
    const system = request.messages.find((m) => m.role === 'system').content
    assert.match(system, /Run the bundled executable/)
    assert.ok(names.includes('typst__read'))
    assert.ok(names.includes('typst__search'))
    server.tool('typst__search', { query: 'table.header' })
    await send('Find the header reference')
    await click('Approve')
    await ready()
    const result = server.requests.at(-1).messages.findLast((m) => m.role === 'tool')
    assert.match(result.content, /model\/table#definitions-header/)
  },
)

desktop(
  'customization, scopes and commands after compaction',
  async ({ app, page, click, server, prompt, send, ready }) => {
    const confirm = () => page.once('dialog', (d) => d.accept())
    const selectEntry = (name) => page.locator('.customize .item').filter({ hasText: name }).click()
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
    assert.match(await page.getByLabel('Scope').inputValue(), /clinegui-/)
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
    await selectEntry('builds')
    await page.getByLabel('Scope').selectOption({ label: 'Global · All workspaces' })
    await click('Save server')
    await page.getByText('Global · Streamable HTTP').waitFor()
    await selectEntry('builds')
    await page.getByLabel('Scope').selectOption({ index: 1 })
    await click('Save server')
    await page.getByText('Workspace · Streamable HTTP').waitFor()
    const dir = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.doesNotMatch(await readFile(join(dir, 'settings.json'), 'utf8'), /mcp-private/)
    for (const [kind, name, content] of [
      ['rule', 'style-guide', 'Follow convention alpha-92'],
      ['skill', 'audit', '---\ndescription: Check documentation\n---\n\nCheck glossary'],
      ['workflow', 'release-review', 'Check release omega-23'],
    ]) {
      await click(kind[0].toUpperCase() + kind.slice(1) + 's')
      await click('New ' + kind)
      if (kind === 'skill') await page.getByLabel('Scope').selectOption('global')
      await page.getByLabel('File name').fill(name)
      await page.getByLabel('Markdown').fill(content)
      if (kind === 'workflow' && process.env.CAPTURE)
        await page.screenshot({ path: 'release/workflow.png' })
      await click('Save ' + kind)
      await page.locator('.customize .item').filter({ hasText: name }).waitFor()
    }
    await click('/release-review')
    assert.equal(await prompt.inputValue(), '/release-review for this project')
    await prompt.fill('/')
    await page.getByRole('option', { name: /audit/ }).waitFor()
    await prompt.press('ArrowDown')
    await page
      .getByRole('option')
      .nth(1)
      .and(page.getByRole('option', { selected: true }))
      .waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/all-commands.png' })
    await prompt.press('Escape')
    assert.equal(await prompt.inputValue(), '/')
    await prompt.fill('/workflow rel')
    await page.getByRole('option', { name: /release-review/ }).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/commands.png' })
    await prompt.press('Tab')
    assert.equal(await prompt.inputValue(), '/workflow release-review ')
    await prompt.pressSequentially('for this project')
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
    await send('Use the server')
    await click('Approve')
    await ready()
    assert.match(JSON.stringify(server.requests.at(-1).messages), /fixture-build-92/)
    server.tool('skills', { skill: 'audit' })
    await send('Load the audit skill')
    await page
      .getByRole('button', { name: /^(Approve|Send)$/ })
      .first()
      .waitFor()
    if (await page.getByRole('button', { name: 'Approve', exact: true }).isVisible())
      await click('Approve')
    await ready()
    assert.match(JSON.stringify(server.requests.at(-1).messages), /Check glossary/)
    await prompt.fill('/skill au')
    await page.getByRole('option', { name: /audit/ }).waitFor()
    await prompt.press('Enter')
    assert.equal(await prompt.inputValue(), '/skill audit ')
    server.stream(['sample '.repeat(19000)], 0)
    await click('Send')
    await ready()
    await send('Continue after custom context compaction')
    await ready()
    await page.getByText('Context compacted', { exact: true }).first().waitFor()
    const checkActive = () => {
      const system = server.requests.at(-1).messages.find((m) => m.role === 'system').content
      assert.match(system, /Check release omega-23/)
      assert.match(system, /Check glossary/)
      assert.match(system, /Follow convention alpha-92/)
      assert.ok(findTool())
    }
    checkActive()
    await click('New task')
    await page.locator('.task .nav').filter({ hasText: 'release-review' }).first().click()
    await page.locator('.thread .user').first().waitFor()
    await send('Continue after reopening')
    await ready()
    checkActive()
    await click('Customize')
    await click('Disable builds')
    await click('Rules')
    await selectEntry('style-guide')
    await click('Disable')
    await page.getByText('Workspace · Disabled').waitFor()
    await click('Close customization')
    await click('New task')
    await send('After disabling')
    await ready()
    assert.equal(findTool(), undefined)
    assert.doesNotMatch(JSON.stringify(server.requests.at(-1).messages), /Follow convention alpha-92/)
    await click('Customize')
    confirm()
    await click('Remove builds')
    await page.getByText('builds', { exact: true }).waitFor({ state: 'detached' })
    for (const [kind, name] of [
      ['rule', 'style-guide'],
      ['skill', 'audit'],
      ['workflow', 'release-review'],
    ]) {
      await click(kind[0].toUpperCase() + kind.slice(1) + 's')
      await selectEntry(name)
      confirm()
      await click('Delete ' + kind)
      await page.locator('.customize .item').filter({ hasText: name }).waitFor({ state: 'detached' })
    }
    await click('Close customization')
  },
)

desktop('user changes to starters survive restart', async ({ page, click, library, restart }) => {
  await click('Customize')
  await click('Disable typst')
  await page.getByRole('button', { name: 'Enable typst', exact: true }).waitFor()
  await click('Close customization')
  const reopened = await restart(async () => {
    await rm(join(library, 'skills', 'typst', 'SKILL.md'))
    await writeFile(join(library, 'skills', 'typst', 'assets', 'template.typ'), 'Custom template')
  })
  await reopened.getByRole('button', { name: 'Customize', exact: true }).click()
  await reopened.getByRole('button', { name: 'Enable typst', exact: true }).waitFor({ timeout: 7500 })
  await assert.rejects(readFile(join(library, 'skills', 'typst', 'SKILL.md')), /ENOENT/)
  assert.equal(
    await readFile(join(library, 'skills', 'typst', 'assets', 'template.typ'), 'utf8'),
    'Custom template',
  )
})

desktop(
  'Typst compiles through the shell with documentation disabled',
  async ({ app, page, folder, send, server, click, ready }) => {
    await click('Customize')
    await click('Disable typst')
    await click('Close customization')
    await writeFile(join(folder, 'report.typ'), '= Local report\n#pagebreak()\nAppendix')
    server.tool('run_commands', {
      commands: ['typst compile report.typ report.pdf'],
    })
    await send('/skill typst Compile report.typ')
    await click('Approve')
    await ready()
    assert.equal((await readFile(join(folder, 'report.pdf'))).subarray(0, 5).toString(), '%PDF-')
    await click('Files')
    await click('report.pdf')
    await checkPdfPreview(app, page, 'report.pdf')
    server.stream(['[Preview report](report.pdf)'], 0)
    await send('Link the report')
    await ready()
    await click('Preview report')
    await checkPdfPreview(app, page, 'report.pdf')
  },
)

desktop(
  'credential guards filter model requests and block direct reads',
  async ({ folder, send, server, ready, page }) => {
    await send('API_KEY=example-fake-test-token')
    await page.locator('.toast').filter({ hasText: 'Message withheld' }).waitFor()
    assert.equal(server.requests.length, 0)
    await writeFile(join(folder, 'fixture.txt'), 'synthetic header alpha-private')
    server.tool('read_files', { files: [{ path: 'fixture.txt' }] })
    await send('Check the model request guard')
    await ready()
    const history = JSON.stringify(server.requests.at(-1).messages)
    assert.doesNotMatch(history, /alpha-private/)
    assert.match(history, /Potential credential withheld/)
    assert.equal(server.headers.at(-1)['x-tenant'], 'alpha-private')
    await writeFile(join(folder, '.env'), 'fake-hidden-value')
    server.tool('read_files', { files: [{ path: '.env' }] })
    await send('Check the file read guard')
    await ready()
    const request = JSON.stringify(server.requests.at(-1))
    assert.doesNotMatch(request, /fake-hidden-value/)
    assert.match(request, /Private file withheld/)
  },
)

desktop(
  'version change resets the profile before loading settings and preserves workspace files',
  async ({ restart, library, folder }) => {
    await writeFile(join(library, 'personal.md'), 'old profile')
    const reopened = await restart(async () => {
      await writeFile(join(library, '..', 'profile-version'), '1.6.0')
      await writeFile(join(library, '..', 'settings.json'), 'invalid old format')
    })
    await reopened.getByRole('button', { name: 'Set up model' }).waitFor()
    await assert.rejects(readFile(join(library, 'personal.md')), /ENOENT/)
    assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Hello')
    assert.match(
      await readFile(join(library, 'skills', 'typst', 'assets', 'template.typ'), 'utf8'),
      /Verification and traceability/,
    )
  },
)

desktop('user coding guides work in Plan', async ({ folder, page, server, send, ready }) => {
  const styles = join(folder, '.cline', 'skills', 'code-conformity', 'styles')
  await mkdir(styles, { recursive: true })
  for (const name of ['general', 'cpp', 'c'])
    await writeFile(join(styles, name + '.md'), 'User guide ' + name)
  await page.locator('.switch button').first().click()
  server.tool('coding_style', { language: 'cpp' })
  await send('Read the workspace guides for sample.cpp')
  await ready()
  const messages = server.requests.at(-1).messages
  const result = messages.findLast((m) => m.role === 'tool').content
  assert.match(result, /general\.md/)
  assert.match(result, /cpp\.md/)
  assert.doesNotMatch(result, /\bc\.md/)
})

desktop(
  'read_files sends large PNGs as vision inputs on both APIs',
  async ({ folder, send, server, ready, click, page }) => {
    await writeFile(join(folder, 'preview.typ'), '= Harness test\nThe Typst compiler is working.')
    server.tool('run_commands', {
      commands: ['typst compile --ignore-system-fonts preview.typ preview.png'],
    })
    await send('Render the preview')
    await click('Approve')
    await ready()
    const png = await readFile(join(folder, 'preview.png'))
    await click('Files')
    await click('preview.png')
    await page
      .getByRole('dialog', { name: 'Image preview' })
      .locator('img')
      .evaluate((img) => img.decode())
    await click('Close preview')
    assert.ok(png.length > 12000)
    const url = 'data:image/png;base64,' + png.toString('base64')
    for (const native of [false, true]) {
      if (native) {
        await click('New task')
        await click('Settings')
        await page.getByLabel('API format').selectOption('openai-native')
        await page.getByPlaceholder('https://server.example/v1').fill(server.url)
        await page.getByPlaceholder('Optional').fill('dummy')
        await click('Save settings')
      }

      server.tool('read_files', { files: [{ path: 'preview.png' }] })
      await send('inspect preview')
      await ready()
      const r = server.requests.at(-1)
      const parts = native ? r.input.at(-1).output : r.messages.at(-1).content
      const image = parts.find((part) => part.type === (native ? 'input_image' : 'image_url'))
      assert.ok((native ? image.image_url : image.image_url.url) === url)
      assert.equal(JSON.stringify(r).split(png.toString('base64')).length, 2)
      assert.ok(!(await page.locator('body').textContent()).includes(png.toString('base64', 0, 48)))
    }

    await click('New task')
    await click('Settings')
    await page.getByText('Advanced model settings').click()
    await page.getByLabel('Image input').selectOption({ label: 'Disabled' })
    await click('Save settings')
    server.tool('read_files', { files: [{ path: 'preview.png' }] })
    await send('inspect without vision')
    await ready()
    const input = JSON.stringify(server.requests.at(-1).input)
    assert.match(input, /does not support image input/)
    assert.doesNotMatch(input, /base64/)
  },
)

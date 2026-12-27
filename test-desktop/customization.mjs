import assert from 'node:assert/strict'
import { checkPdfPreview } from './pdf.mjs'
import { desktop } from './fixture.mjs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

desktop(
  'installer defaults and external stdio MCP tool',
  async ({ page, click, server, prompt, send, ready }) => {
    assert.equal(
      await page.locator('[title="Open files"], [title="Browse files to add context"]').count(),
      0,
    )
    await click('Customize')
    await page.getByRole('button', { name: 'Disable ssh', exact: true }).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/starters.png' })
    await page.locator('.customize .item').getByText('ssh', { exact: true }).click()
    assert.equal(await page.getByLabel('Transport').inputValue(), 'stdio')
    assert.match(await page.getByLabel('Executable').inputValue(), /ssh-mcp(\.exe)?$/)
    await click('Test connection')
    await page.getByText('Connected · 4 tools').waitFor()
    await page.getByText('ssh_exec', { exact: true }).waitFor()
    await click('Cancel')
    await click('Close customization')
    await prompt.fill('/skill code-r')
    await page.getByRole('option', { name: /code-review.*Review code/ }).click()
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
    assert.match(system, /Preserve unrelated work/)
    assert.match(system, /Evidence-based code review/)
    for (const name of ['code-review', 'code-conformity', 'technical-documentation'])
      assert.match(JSON.stringify(request), new RegExp(name))
    const ssh = names.find((name) => name.endsWith('__ssh_exec'))
    assert.ok(ssh, names.join(' '))
    // Exercise approval and the actual server without opening a network connection.
    server.tool(ssh, { host: '-invalid', command: 'hostname' })
    await send('Check remote identity')
    await click('Approve')
    await ready()
    const result = server.requests.at(-1).messages.findLast((m) => m.role === 'tool')
    assert.match(result.content, /Specify an SSH alias/)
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
      assert.match(system, /Preserve unrelated work/)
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
  await click('Disable ssh')
  await page.getByRole('button', { name: 'Enable ssh', exact: true }).waitFor()
  await click('Close customization')
  const reopened = await restart(async () => {
    await rm(join(library, 'skills', 'code-review', 'SKILL.md'))
    await writeFile(join(library, 'rules', 'assistant.md'), 'Custom rule')
  })
  await reopened.getByRole('button', { name: 'Customize', exact: true }).click()
  await reopened.getByRole('button', { name: 'Enable ssh', exact: true }).waitFor({ timeout: 7500 })
  await assert.rejects(readFile(join(library, 'skills', 'code-review', 'SKILL.md')), /ENOENT/)
  assert.equal(await readFile(join(library, 'rules', 'assistant.md'), 'utf8'), 'Custom rule')
})

desktop(
  'Typst document creation, compilation and isolation',
  async ({ app, page, folder, send, server, click, ready }) => {
    const call = async (tool, path) => {
      server.tool('typst__typst_' + tool, { path })
      await send('/skill technical-documentation Prepare an example procedure')
      await click('Approve')
      await ready()
      return server.requests.at(-1).messages.findLast((m) => m.role === 'tool').content
    }
    const starter = await call('init', 'report.md')
    assert.match(starter, /Created report.md/)
    for (const token of ['@flow', '@bars', '@field', '- [ ]', '@page'])
      assert.ok(starter.includes(token), token)
    const system = server.requests.at(-1).messages.find((m) => m.role === 'system').content
    assert.match(system, /For every document or PDF use the Typst MCP/)
    assert.match(system, /typst__typst_init.*report.md/s)
    assert.match(system, /typst__typst_compile/)
    assert.match(await call('compile', 'report.md'), /Compiled report.pdf.*unchanged example/s)
    await click('Files')
    await click('report.pdf')
    await checkPdfPreview(app, page, 'report.pdf')
    server.stream(['[Preview report](report.pdf)'], 0)
    await send('Link the report')
    await ready()
    await click('Preview report')
    await checkPdfPreview(app, page, 'report.pdf')
    await writeFile(join(folder, 'report.md'), '# Review\n\n@bars Status | Open=private-fixture')
    const diagnostic = await call('compile', 'report.md')
    assert.match(diagnostic, /Markdown line 3.*@bars/)
    assert.doesNotMatch(diagnostic, /private-fixture/)
    await writeFile(
      join(folder, 'report.md'),
      '# Trial\n\n#read("hello.md")\n\n- Engineering & QA: 2 < 3, 100%',
    )
    assert.match(await call('compile', 'report.md'), /Compiled report-2.pdf/)
    assert.match(await call('init', 'sample.typ'), /Created sample.typ/)
    const source = await readFile(join(folder, 'sample.typ'), 'utf8')
    assert.match(source, /Verification and traceability/)
    assert.match(await call('init', 'sample.typ'), /new .typ name/)
    assert.match(await call('compile', 'sample.typ'), /Compiled sample.pdf/)
    assert.equal((await readFile(join(folder, 'sample.pdf'))).subarray(0, 5).toString(), '%PDF-')
    assert.match(await call('compile', 'sample.typ'), /Compiled sample-2.pdf/)
    assert.match(await call('init', '../unsafe.typ'), /workspace-relative/)
    await writeFile(join(folder, 'sample.typ'), '#read("hello.md")')
    assert.match(await call('compile', 'sample.typ'), /line:column/)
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
    assert.match(await readFile(join(library, 'rules', 'assistant.md'), 'utf8'), /Safe engineering/)
  },
)

desktop('the conformity skill looks up scoped guides in Plan', async ({ page, server, send, ready }) => {
  await page.locator('.switch button').first().click()
  server.tool('coding_style', { language: 'cpp' })
  await send('/skill code-conformity Review sample.cpp')
  await ready()
  const messages = server.requests.at(-1).messages
  assert.match(messages.find((m) => m.role === 'system').content, /Look up the guides first/)
  const result = messages.findLast((m) => m.role === 'tool').content
  assert.match(result, /general\.md/)
  assert.match(result, /cpp\.md/)
  assert.doesNotMatch(result, /\bc\.md/)
})

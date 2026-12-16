import assert from 'node:assert/strict'
import { desktop } from './fixture.mjs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

desktop(
  'built-in MCP tools and global starters',
  async ({ page, click, server, prompt, send, ready }) => {
    assert.equal(
      await page.locator('[title="Open files"], [title="Browse files to add context"]').count(),
      0,
    )
    await click('Customize')
    await page.getByRole('button', { name: 'Disable git-changes' }).waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/starters.png' })
    await page.locator('.customize .item').filter({ hasText: 'project-map' }).click()
    await click('Test connection')
    await page.getByText('Connected · 1 tool').waitFor()
    await click('Cancel')
    await click('Close customization')
    await prompt.fill('/workflow review')
    await page.getByRole('option', { name: /review-changes.*Review local changes/ }).click()
    await click('Send')
    await ready()
    const request = server.requests.at(-1)
    const names = request.tools.map((t) => t.function.name)
    console.log('Act tools', names.join(' '))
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
    assert.match(system, /Return findings in order of impact/)
    for (const name of ['trace-code', 'test-design', 'debug-failure'])
      assert.match(JSON.stringify(request), new RegExp(name))
    for (const [tool, marker] of [
      ['project_map', /sample.cpp/],
      ['git_changes', /## /],
    ]) {
      const name = names.find((n) => n.includes(tool))
      assert.ok(name, names.join(' '))
      server.tool(name, {})
      await send('Use ' + tool)
      await click('Approve')
      await ready()
      const result = server.requests
        .at(-1)
        .messages.filter((m) => m.role === 'tool')
        .at(-1)
      assert.match(result.content, marker)
    }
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
    await page.getByRole('option', { name: /debug-failure/, selected: true }).waitFor()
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
  await click('Disable git-changes')
  await page.getByRole('button', { name: 'Enable git-changes' }).waitFor()
  await click('Close customization')
  const reopened = await restart(async () => {
    await rm(join(library, 'workflows', 'review-changes.md'))
    await writeFile(join(library, 'rules', 'engineering.md'), 'Custom rule')
  })
  await reopened.getByRole('button', { name: 'Customize', exact: true }).click()
  await reopened.getByRole('button', { name: 'Enable git-changes' }).waitFor({ timeout: 7500 })
  await assert.rejects(readFile(join(library, 'workflows', 'review-changes.md')), /ENOENT/)
  assert.equal(await readFile(join(library, 'rules', 'engineering.md'), 'utf8'), 'Custom rule')
})

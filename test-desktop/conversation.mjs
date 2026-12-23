import assert from 'node:assert/strict'
import { desktop } from './fixture.mjs'

desktop('history, search and resume', async ({ page, click, server, send }) => {
  const title = 'Check the workspace and summarize all changes to the current branch'
  server.tool('run_commands', { commands: ['echo sandbox-test'] })
  await send(title)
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
  await send('Next question')
  await page.locator('article').nth(1).waitFor()
  assert.match(JSON.stringify(server.requests.at(-1).messages), /Check the workspace/)
})

desktop(
  'edit a prompt in place, keep prior tools and discard later commands',
  async ({ page, click, server, prompt, send, ready }) => {
    const history = () => page.evaluate(() => window.desktop.call('history'))
    const edit = page.getByRole('button', { name: 'Edit message' })
    server.tool('ask_question', { question: 'Where?', options: ['README', 'Notes'] })
    await send('Keep this first turn')
    await click('Notes')
    await ready()
    assert.equal(await edit.count(), 1)
    await send('duplicate')
    await ready()
    await send('duplicate')
    await ready()
    await send('/skill code-review future details')
    await ready()
    const [original] = await history()
    await prompt.fill('my own draft')
    await edit.nth(2).click()
    assert.equal(await prompt.inputValue(), 'duplicate')
    await prompt.fill('do not submit')
    await page.keyboard.press('Escape')
    assert.equal(await prompt.inputValue(), 'my own draft')
    assert.equal(await edit.count(), 4)
    await edit.nth(2).click()
    await prompt.fill('revised request')
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/edit-prompt.png' })
    await click('Resend')
    await ready()
    const messages = server.requests.at(-1).messages
    assert.equal(messages.filter((m) => m.content === 'duplicate').length, 1)
    assert.equal(messages.at(-1).content, 'revised request')
    assert.ok(messages.some((m) => m.role === 'tool' && m.content === 'Notes'))
    assert.doesNotMatch(JSON.stringify(messages), /future details|Evidence-based code review/)
    assert.equal(await prompt.inputValue(), 'my own draft')
    assert.equal(await edit.count(), 3)
    assert.deepEqual(
      (await history()).map((t) => t.id),
      [original.id],
    )
    await click('New task')
    await page.locator('.task .nav').first().click()
    await page.getByText('revised request', { exact: true }).waitFor()
    assert.equal(await edit.count(), 3)
    await edit.first().click()
    await prompt.fill('/workflow unknown-command')
    await click('Resend')
    await page.locator('.toast').filter({ hasText: 'Could not edit message' }).waitFor()
    await click('Dismiss notification')
    assert.equal(await page.locator('.toast').count(), 0)
    assert.equal(await prompt.inputValue(), '/workflow unknown-command')
    await click('Cancel')
    assert.equal(await prompt.inputValue(), '')
    assert.equal(await edit.count(), 3)
    await edit.first().click()
    await prompt.fill('new first question')
    await prompt.press('Enter')
    await ready()
    assert.deepEqual(
      server.requests
        .at(-1)
        .messages.filter((m) => m.role !== 'system')
        .map((m) => m.content),
      ['new first question'],
    )
    assert.deepEqual(
      (await history()).map((t) => t.id),
      [original.id],
    )
    await click('New task')
    await page.locator('.task .nav').filter({ hasText: 'new first question' }).click()
    await page.locator('.thread .user').first().waitFor()
    assert.equal(await edit.count(), 1)
    assert.equal(await page.locator('article').count(), 1)
  },
)

desktop(
  'replacing a compacted turn drops obsolete context even after reopening',
  async ({ page, click, server, ready, send, prompt }) => {
    server.stream(['obsolete '.repeat(19000)], 0)
    await send('Old context')
    await ready()
    await send('Summarize')
    await ready()
    await page.getByText('Context compacted', { exact: true }).waitFor()
    await click('Edit message')
    await prompt.fill('Fresh start')
    await click('Resend')
    await ready()
    await click('New task')
    await page.locator('.task .nav').filter({ hasText: 'Fresh start' }).click()
    await page.locator('.thread .user').first().waitFor()
    await click('Context usage')
    await page.locator('#context-usage').waitFor()
    assert.doesNotMatch(await page.locator('#context-usage').innerText(), /Last compacted/)
    await page.keyboard.press('Escape')
    await send('Follow up')
    await ready()
    const current = JSON.stringify(server.requests.at(-1).messages)
    assert.match(current, /Fresh start/)
    assert.doesNotMatch(current, /obsolete obsolete|Old context|Summarize/)
  },
)

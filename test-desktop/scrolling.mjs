import assert from 'node:assert/strict'
import { desktop } from './fixture.mjs'
const lines = (label) => Array.from({ length: 400 }, (_, i) => label + ' ' + (i + 1)).join('\n')

desktop(
  'scrolling and selection during streaming and approvals',
  async ({ app, page, click, server, send, ready }) => {
    const requestLongCommand = () =>
      server.tool('run_commands', { commands: ['echo ' + lines('Review')] })
    server.stream(['select me\n' + 'Line of output\n'.repeat(160), ...Array(45).fill('more text\n')], 45)
    await send('Generate a long response')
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
    await ready()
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
    await send('Review a long command')
    await page.locator('.review').waitFor()
    assert.deepEqual(await viewport(), before)
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/approval.png' })
    await page.locator('.review pre').hover()
    await page.mouse.wheel(0, 500)
    await page.waitForFunction(() => document.querySelector('.review pre').scrollTop > 0)
    assert.deepEqual(await viewport(), before)
    await click('Reject')
    await ready()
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
    await send('Review again')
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
    await ready()
    await atBottom()
    assert.deepEqual((await viewport()).slice(0, 2), compact)
  },
)

async function waitForMoreText(page) {
  const length = await page.locator('.stream').evaluate((el) => el.textContent.length)
  await page.waitForFunction(
    (size) => document.querySelector('.stream')?.textContent.length > size,
    length,
  )
}

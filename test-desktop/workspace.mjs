import assert from 'node:assert/strict'
import { desktop } from './fixture.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

desktop(
  'connection and authenticated discovery',
  async ({ app, page, click, server }) => {
    await page.locator('textarea').waitFor()
    const version = await app.evaluate(({ app }) => app.getVersion())
    await page
      .locator('.brand')
      .getByText('v' + version, { exact: true })
      .waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/home.png' })
    await click('Set up model')
    await page.getByPlaceholder('https://server.example/v1').fill(server.url)
    await click('Add header')
    await page.getByPlaceholder('Header name').fill('X-Tenant')
    await page.getByPlaceholder('Header value').fill('incorrect')
    await page
      .locator('dialog')
      .getByText(/HTTP 401/)
      .waitFor()
    await page.getByPlaceholder('Model ID').fill('manual')
    await page.getByPlaceholder('Header value').fill('alpha-private')
    await page.getByPlaceholder('Optional').fill('dummy')
    await page.getByText('2 models available').waitFor()
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/settings.png' })
    assert.equal(await page.getByPlaceholder('Model ID').inputValue(), 'manual')
    await page.getByTitle('Use test for Act').click()
    assert.equal(await page.getByPlaceholder('Model ID').inputValue(), 'test')
    await page.getByPlaceholder('Same as Act').focus()
    await page.getByTitle('Use other for Plan').click()
    assert.equal(await page.getByPlaceholder('Same as Act').inputValue(), 'other')
    await page.getByText('Advanced model settings').click()
    await page.getByLabel('Temperature').fill('0.42')
    await page.getByLabel('Context window (tokens)').fill('32000')
    await page.getByLabel('Max output tokens').fill('1234')
    await page.getByLabel('Reasoning effort').selectOption({ label: 'high' })
    await page.getByLabel('Context compaction').selectOption({ label: 'Basic · trim older context' })
    await page.locator('dialog .advanced').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/advanced.png' })
    await click('Save settings')
    await page.locator('dialog').waitFor({ state: 'detached' })
    const dataDir = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.doesNotMatch(await readFile(join(dataDir, 'settings.json'), 'utf8'), /dummy|alpha-private/)
    const previous = server.models.length
    server.failDiscovery(1)
    await click('Settings')
    await page
      .locator('dialog')
      .getByText(/Retrying 1 of 3/)
      .waitFor()
    await page.getByText('2 models available').waitFor()
    assert.equal(server.models.length - previous, 2)
    assert.equal(await page.getByLabel('Temperature').inputValue(), '0.42')
    assert.equal(server.models.at(-1)['x-tenant'], 'alpha-private')
    await click('Save settings')
  },
  { fresh: true },
)

desktop('interactive terminal and output', async ({ page, click, folder }) => {
  await page.getByTitle('Toggle terminal').click()
  await page.locator('.xterm-helper-textarea').waitFor()
  await page.keyboard.type('echo terminal-ready > probe.txt')
  await page.keyboard.press('Enter')
  for (let i = 0; i < 60; i++) {
    if ((await readFile(join(folder, 'probe.txt'), 'utf8').catch(() => '')).includes('terminal-ready'))
      break
    await delay(100)
  }
  assert.match(await readFile(join(folder, 'probe.txt'), 'utf8'), /terminal-ready/)
  await page.keyboard.type('echo second-line')
  await page.keyboard.press('Enter')
  await delay(200)
  await click('Add output to chat')
  assert.match(await page.locator('.box textarea').inputValue(), /terminal-ready[\s\S]*second-line/)
  await page.locator('.box textarea').fill('')
  await page.getByTitle('End shell').click()
})

desktop(
  'resize workspace panes without losing edits or the running shell',
  async ({ app, page, click }) => {
    // Allow teardown if an assertion fails while the editor is dirty.
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    const divider = (name) => page.getByRole('separator', { name: 'Resize ' + name })
    const width = async (selector) => (await page.locator(selector).boundingBox()).width
    const terminalHeight = async () => (await page.locator('.terminal-panel').boundingBox()).height
    async function drag(name, dx, dy) {
      const { x, y, width, height } = await divider(name).boundingBox()
      const cx = x + width / 2,
        cy = y + height / 2
      await page.mouse.move(cx, cy)
      await page.mouse.down()
      await page.mouse.move(cx + dx, cy + dy, { steps: 4 })
      await page.mouse.up()
    }

    const sidebar = await width('aside')
    await drag('sidebar', 55, 0)
    assert.equal(await width('aside'), sidebar + 55)
    await click('Files')
    await click('hello.md')
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' unsaved')
    const editor = await width('.editor')
    const chat = await width('.chat')
    await drag('editor', 65, 0)
    assert.equal(await width('.editor'), editor - 65)
    assert.equal(await width('.chat'), chat + 65)

    const toggle = () => page.getByTitle('Toggle terminal').click()
    await toggle()
    await page.locator('.xterm-helper-textarea').waitFor()
    await page.keyboard.type('marker=retained')
    await page.keyboard.press('Enter')
    const rows = await page.locator('.xterm-rows > div').count()
    const terminal = await terminalHeight()
    await drag('terminal', 0, -75)
    assert.equal(await terminalHeight(), terminal + 75)
    await page.waitForFunction((n) => document.querySelectorAll('.xterm-rows > div').length > n, rows)
    await toggle()
    assert.equal(await divider('terminal').count(), 0)
    await toggle()
    assert.equal(await terminalHeight(), terminal + 75)
    await page.locator('.xterm-helper-textarea').focus()
    await page.keyboard.type('echo session-$marker')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() =>
      document.querySelector('.xterm-rows').textContent.includes('session-retained'),
    )
    await divider('terminal').press('ArrowDown')
    assert.equal(await terminalHeight(), terminal + 65)
    await divider('terminal').dblclick()
    assert.equal(await terminalHeight(), terminal)
    await divider('editor').press('End')
    assert.ok((await width('.chat')) >= 370)
    const windowSize = await page.evaluate(() => [innerWidth, innerHeight])
    const resize = (size) =>
      app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
        size,
      )
    await resize([900, 620])
    await page.waitForFunction(
      () => innerWidth === 900 && document.querySelector('.chat').clientWidth >= 370,
    )
    assert.ok((await width('.editor')) >= 310)
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/panes.png' })
    await resize(windowSize)
    await page.waitForFunction((n) => document.querySelector('aside').clientWidth === n, sidebar + 55)
    assert.equal(await page.locator('.cm-content').innerText(), '# Hello unsaved')
    await page.keyboard.press('Control+s')
    await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
    await page.reload()
    await page.locator('aside').waitFor()
    assert.equal(await width('aside'), sidebar + 55)
    await divider('sidebar').press('Enter')
    assert.equal(await width('aside'), sidebar)
  },
)

desktop('appearance follows the selected theme across open panes', async ({ app, page, click }) => {
  await click('Files')
  await click('sample.cpp')
  await page.locator('.cm-content').waitFor()
  await page.getByTitle('Toggle terminal').click()
  await page.locator('.xterm-helper-textarea').waitFor()
  const colors = () =>
    page.evaluate(() =>
      ['.app', '.cm-editor', '.terminal-panel'].map(
        (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor,
      ),
    )
  const dark = await colors()
  const shell = await page.locator('.xterm-helper-textarea').elementHandle()
  for (const theme of ['light', 'system', 'dark']) {
    await click('Settings')
    await page.getByLabel('Appearance').selectOption(theme)
    await click('Save settings')
    await page.locator('dialog').waitFor({ state: 'detached' })
    assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), theme)
    const current = await app.evaluate(({ nativeTheme }) =>
      nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
    )
    await page.locator('.app[data-theme="' + current + '"]').waitFor()
    const backgrounds = await colors()
    assert.equal(backgrounds[0], backgrounds[1])
    assert.ok(backgrounds.every((color, index) => (color === dark[index]) === (current === 'dark')))
    assert.ok(await shell.evaluate((element) => element.isConnected))
  }
})

desktop('editor syntax, saving and undo', async ({ app, page, click, folder, git }) => {
  await click('Files')
  await click('sample.cpp')
  const syntax = page.getByLabel('Syntax highlighting')
  await page.locator('.cm-content .cm-line span').first().waitFor()
  assert.equal(await syntax.inputValue(), 'C++')
  await page.getByTitle('Word wrap').click()
  await page.locator('.cm-lineWrapping').waitFor()
  await page.getByTitle('Find and replace (Ctrl+F)').click()
  await page.locator('.cm-search input').first().fill('return')
  if (process.env.CAPTURE) await page.screenshot({ path: 'release/editor.png' })
  await page.keyboard.press('Escape')
  await click('hello.md')
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' world')
  await click('hello.md')
  await page.getByText('hello.md •').waitFor()
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  page.once('dialog', (dialog) => dialog.accept())
  await page.locator('main .crumb').click()
  await page.locator('main .crumb:enabled').waitFor()
  assert.equal(await page.locator('.editor .cm-content').innerText(), '# Hello world')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
  assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Hello world')
  await page.locator('.editor .cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('!')
  await page.getByText('hello.md •').waitFor()
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
  await click('Close editor')
  assert.match(git('diff').toString(), /Hello world/)
})

desktop(
  'approved edit survives retries and cancelled edit leaves disk intact',
  async ({ page, click, folder, server, send, ready }) => {
    await writeFile(join(folder, 'hello.md'), '# Hello world')
    const requestEdit = (before, after) =>
      server.tool('editor', {
        path: join(folder, 'hello.md'),
        old_text: before,
        new_text: after,
      })
    requestEdit('# Hello world', '# Updated')
    await send('Update the title')
    await page.getByText('Approve', { exact: true }).waitFor()
    server.fail(503, 1)
    await click('Approve')
    await page.locator('.issue[data-state="recovered"]').waitFor()
    assert.equal(await page.locator('.review').count(), 0)
    await ready()
    assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Updated')
    requestEdit('# Updated', '# Cancelled')
    await send('Cancel me')
    await page.getByText('Approve', { exact: true }).waitFor()
    await click('Stop')
    await ready()
    assert.equal(await readFile(join(folder, 'hello.md'), 'utf8'), '# Updated')
  },
)

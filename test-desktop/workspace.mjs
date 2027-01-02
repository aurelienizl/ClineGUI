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
    await page.locator('dialog.settings').waitFor({ state: 'detached' })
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
  await click('Open terminal')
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
  assert.ok(await page.locator('.box textarea').evaluate((node) => node === document.activeElement))
  await click('Open terminal')
  await click('End shell')
  await page.locator('dialog.terminal').waitFor({ state: 'detached' })
  await click('Open terminal')
  await page.waitForFunction(() => document.activeElement.classList.contains('xterm-helper-textarea'))
  await page.keyboard.type('sleep 1; exit')
  await page.keyboard.press('Enter')
  await click('Close terminal')
  await click('Settings')
  await page.locator('dialog.terminal').waitFor({ state: 'detached' })
  await page.getByRole('dialog', { name: 'Settings' }).waitFor()
})

desktop(
  'editor and terminal dialogs preserve edits and the shell without resizing chat',
  async ({ app, page, click }) => {
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 620))
    await page.waitForFunction(() => innerWidth === 900)
    const chat = () => page.locator('.chat').boundingBox()
    const before = await chat()
    assert.equal(await page.getByRole('separator').count(), 0)
    assert.ok(await page.locator('.brand').evaluate((brand) => brand.scrollWidth <= brand.clientWidth))
    await click('Files')
    await click('hello.md')
    const editor = page.getByRole('dialog', { name: 'File editor' })
    await editor.locator('.cm-content').waitFor()
    assert.deepEqual(await chat(), before)
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' unsaved')
    await editor.getByText('hello.md •').waitFor()
    await click('Close editor')
    await editor.waitFor({ state: 'hidden' })
    await click('Open terminal')
    const terminal = page.getByRole('dialog', { name: 'Terminal' })
    await terminal.locator('.xterm-helper-textarea').waitFor()
    assert.deepEqual(await chat(), before)
    await page.keyboard.type('marker=retained')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await terminal.waitFor({ state: 'hidden' })
    await click('Open terminal')
    await page.waitForFunction(() => document.activeElement.classList.contains('xterm-helper-textarea'))
    await page.keyboard.type('echo session-$marker')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() =>
      document.querySelector('.xterm-rows').textContent.includes('session-retained'),
    )
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/terminal-popup.png' })
    await click('Close terminal')
    await click('Resume editor')
    await editor.waitFor()
    assert.equal(await editor.locator('.cm-content').innerText(), '# Hello unsaved')
    assert.equal(await page.locator('dialog[open]').count(), 1)
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/editor-popup.png' })
    await page.keyboard.press('Control+s')
    await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
    await page.keyboard.press('Control+a')
    await page.getByTitle('Add selection or path to chat').click()
    await editor.waitFor({ state: 'hidden' })
    assert.match(await page.locator('.box textarea').inputValue(), /@hello.md\n# Hello unsaved/)
    assert.deepEqual(await chat(), before)
  },
)

desktop('appearance updates retained editor and terminal dialogs', async ({ app, page, click }) => {
  await click('Files')
  await click('sample.cpp')
  await page.locator('.cm-content').waitFor()
  await click('Close editor')
  await click('Open terminal')
  await page.locator('.xterm-helper-textarea').waitFor()
  await click('Close terminal')
  const colors = () =>
    page.evaluate(() =>
      ['.app', '.cm-editor', '.console'].map(
        (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor,
      ),
    )
  const dark = await colors()
  const shell = await page.locator('.xterm-helper-textarea').elementHandle()
  for (const theme of ['light', 'system', 'dark']) {
    await click('Settings')
    await page.getByLabel('Appearance').selectOption(theme)
    await click('Save settings')
    await page.locator('dialog.settings').waitFor({ state: 'detached' })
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
  await page.locator('.cm-search').waitFor({ state: 'detached' })
  await page.locator('dialog.editor[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog.editor').waitFor({ state: 'hidden' })
  await click('hello.md')
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' world')
  await click('Close editor')
  await click('hello.md')
  await page.getByText('hello.md •').waitFor()
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  await click('Close editor')
  page.once('dialog', (dialog) => dialog.accept())
  await page.locator('main .crumb').click()
  await page.locator('main .crumb:enabled').waitFor()
  await click('Resume editor')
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
  await writeFile(join(folder, 'hello.md'), '# Updated by another tool')
  await click('Resume editor')
  await page.locator('.cm-content').getByText('# Updated by another tool').waitFor()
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

desktop('header theme switch persists without changing the model', async ({ page, click, restart }) => {
  await click('Switch to light mode')
  await page.locator('.app[data-theme=light]').waitFor()
  const reopened = await restart()
  await reopened.locator('.app[data-theme=light]').waitFor()
  await reopened.getByRole('button', { name: 'test', exact: true }).waitFor()
  await reopened.getByTitle('Switch to dark mode').click()
  await reopened.locator('.app[data-theme=dark]').waitFor()
})

desktop(
  'workspace citations open reports, select code and preserve unsaved edits',
  async ({ app, page, server, send, ready, folder, click }) => {
    await app.evaluate(({ shell, dialog }) => {
      dialog.showMessageBoxSync = () => 1
      globalThis.openedFiles = []
      shell.openPath = async (target) => {
        globalThis.openedFiles.push(target)
        return ''
      }
    })
    const opened = () => app.evaluate(() => globalThis.openedFiles)
    await writeFile(join(folder, 'Study guide.pdf'), 'fixture')
    await writeFile(join(folder, 'sample.cpp'), 'first\nsecond\nthird\nfourth')
    server.stream(
      [
        'The study guide is ready.\n\n[Open PDF report](Study%20guide.pdf)\n[Edit Markdown](hello.md)\n\n',
        'See [the implementation](sample.cpp#L2-L3) and [the last line](sample.cpp#L4).\n\n',
        '[Stale line](sample.cpp#L99) [Missing file](missing.md) [Outside](../file.md) [Web](https://example.org) [Scheme](file:///tmp/x)\n\n',
        '`[Example](hello.md)` <a href="hello.md">HTML</a>',
      ],
      5,
    )
    await send('Generate the study guide')
    await ready()
    assert.match(JSON.stringify(server.requests[0].messages), /relative Markdown links/)
    const link = (name) => page.locator('article').getByRole('button', { name, exact: true })
    await link('Open PDF report').waitFor()
    assert.equal(await page.locator('article .file-link').count(), 6)
    assert.equal(await page.locator('article a').count(), 0)
    assert.deepEqual(await opened(), [])
    assert.equal(await link('Open PDF report').getAttribute('title'), 'Study guide.pdf')
    await link('the implementation').click()
    await page.waitForFunction(() => window.getSelection().toString() === 'second\nthird')
    if (process.env.CAPTURE) await page.screenshot({ path: 'release/citations.png' })
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' unsaved')
    await click('Close editor')
    await link('Open PDF report').press('Enter')
    await page.getByRole('alert').filter({ hasText: 'PDF header' }).waitFor()
    await click('Close preview')
    assert.deepEqual(await opened(), [])
    await link('the last line').click()
    await page.getByText('Ln 4, Col 1', { exact: true }).waitFor()
    await click('Close editor')
    await link('Stale line').click()
    await page.getByRole('alert').filter({ hasText: 'linked lines' }).waitFor()
    await click('Close editor')
    await link('Missing file').click()
    await page.locator('.toast').filter({ hasText: 'missing.md' }).waitFor()
    await click('Dismiss notification')
    const dismissed = page.waitForEvent('dialog').then((d) => d.dismiss())
    await link('Edit Markdown').click()
    await dismissed
    await click('Resume editor')
    assert.match(await page.locator('.cm-content').innerText(), /unsaved/)
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+s')
    await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
    await click('Close editor')
    await click('New task')
    await page.locator('.task .nav').first().click()
    await link('Edit Markdown').click()
    await page.locator('.cm-content').getByText('# Hello').waitFor()
  },
)

desktop(
  'proxy PAC routes discovery and both streaming APIs with the configured headers',
  async ({ page, click, server, send, ready }) => {
    await click('Set up model')
    await page.getByPlaceholder('https://server.example/v1').fill('http://model.invalid/v1')
    await click('Add header')
    await page.getByPlaceholder('Header name').fill('X-Tenant')
    await page.getByPlaceholder('Header value').fill('alpha-private')
    await page.getByText('2 models available').waitFor()
    await page.getByTitle('Use test for Act').click()
    await click('Save settings')
    await click('Open folder')
    await page.locator('main .crumb:enabled').waitFor()
    await send('Test proxied chat')
    await page.getByText('Hello developer', { exact: true }).waitFor()
    assert.ok(server.proxied.includes('http://model.invalid/v1/models'))
    assert.equal(server.models.at(-1).authorization, undefined)
    assert.equal(server.proxied.at(-1), 'http://model.invalid/v1/chat/completions')
    assert.equal(server.headers.at(-1)['x-tenant'], 'alpha-private')
    assert.equal(server.headers.at(-1).authorization, undefined)

    await ready()
    await click('Settings')
    await page.getByLabel('API format').selectOption('openai-native')
    await page.getByPlaceholder('https://server.example/v1').fill('http://model.invalid/v1')
    await page.getByPlaceholder('Optional').fill('dummy')
    await click('Add header')
    await page.getByPlaceholder('Header name').fill('X-Tenant')
    await page.getByPlaceholder('Header value').fill('alpha-private')
    await page.getByText('2 models available').waitFor()
    assert.equal(server.models.at(-1).authorization, 'Bearer dummy')
    await click('Save settings')
    await click('New task')
    await send('Test proxied Responses')
    await page.getByText('Responses ready', { exact: true }).waitFor()
    assert.equal(server.proxied.at(-1), 'http://model.invalid/v1/responses')
    assert.equal(server.headers.at(-1)['x-tenant'], 'alpha-private')
    assert.equal(server.headers.at(-1).authorization, 'Bearer dummy')

    // A denied HTTPS tunnel should identify the proxy, not blame the model key.
    const discover = (url) =>
      page.evaluate(
        (url) =>
          window.desktop.call('models', {
            url,
            id: 'check',
            headers: [{ name: 'X-Tenant', value: 'alpha-private' }],
          }),
        url,
      )
    await assert.rejects(discover('https://model.invalid/v1'), /through the proxy/)
    assert.equal(server.proxied.at(-1), 'model.invalid:443')
    await assert.rejects(discover('http://model.invalid/redirect'), /redirected/)
    assert.ok(!server.proxied.includes('http://model.invalid/forwarded'))
  },
  { fresh: true, proxy: true },
)

desktop(
  'image preview fits and zooms from Files and chat',
  async ({ page, folder, click, send, ready, server }) => {
    await writeFile(
      join(folder, 'drawing.SVG'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="100%" height="100%" fill="blue"/></svg>',
    )
    await writeFile(join(folder, 'broken.png'), 'invalid')
    await click('Files')
    await click('hello.md')
    await page.locator('.cm-content').focus()
    await page.keyboard.type('draft text')
    await click('Close editor')
    await click('drawing.SVG')
    const preview = page.getByRole('dialog', { name: 'Image preview' })
    const picture = preview.getByRole('img', { name: 'drawing.SVG' })
    await picture.evaluate((img) => img.decode())
    assert.ok(
      await picture.evaluate((img) => img.width < img.naturalWidth && img.height < img.naturalHeight),
    )
    await click('Original size')
    assert.ok(
      await picture.evaluate(
        (img) => img.width === 2400 && img.parentElement.scrollWidth > img.parentElement.clientWidth,
      ),
    )
    await click('Fit image')
    await page.keyboard.press('Escape')
    await preview.waitFor({ state: 'detached' })
    await click('broken.png')
    await preview.getByRole('alert').waitFor()
    await click('Close preview')
    await click('Resume editor')
    assert.match(await page.locator('.cm-content').innerText(), /draft text/)
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+s')
    await page.waitForFunction(() => document.querySelector('[title="Save (Ctrl+S)"]').disabled)
    await click('Close editor')
    assert.equal(server.requests.length, 0)
    server.stream(['[Diagram](drawing.SVG)'], 0)
    await send('Link the drawing')
    await ready()
    await click('Diagram')
    await picture.evaluate((img) => img.decode())
    await click('Close preview')
  },
)

desktop(
  'update bubble opens only the stable release after a manual check',
  async ({ app, page, click }) => {
    const check = page.getByRole('button', { name: 'Check for updates' })
    await check.waitFor()
    await page.waitForFunction(() => !document.querySelector('.version').disabled)
    assert.equal(await page.locator('.toast').count(), 0)
    await app.evaluate(({ net, shell, app }) => {
      globalThis.opened = []
      shell.openExternal = async (url) => globalThis.opened.push(url)
      let calls = 0
      net.fetch = async () => {
        if (++calls === 1) throw Error('offline')
        return Response.json({
          tag_name: calls === 2 ? 'v' + app.getVersion() : 'v99.0.0',
          html_url: 'https://example.org/',
        })
      }
    })
    await check.click()
    await page.getByText('Could not check for updates').waitFor()
    await check.click()
    await page.getByText('ClineGUI is up to date').waitFor()
    assert.equal(await page.locator('.brand .update').count(), 0)
    await check.click()
    const bubble = page.getByRole('button', { name: 'Open v99.0.0 on GitHub' })
    await bubble.waitFor()
    assert.match(await bubble.getAttribute('title'), /resets your local profile/)
    await app.evaluate(({ net }) => {
      net.fetch = async () => {
        throw Error('offline')
      }
    })
    await page.reload()
    await bubble.waitFor()
    assert.ok(await page.locator('.brand').evaluate((brand) => brand.scrollWidth <= brand.clientWidth))
    await click('Open v99.0.0 on GitHub')
    assert.deepEqual(await app.evaluate(() => globalThis.opened), [
      'https://github.com/aurelienizl/ClineGUI/releases/tag/v99.0.0',
    ])
  },
  { fresh: true },
)

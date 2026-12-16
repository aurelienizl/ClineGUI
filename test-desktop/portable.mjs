import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { startModelServer } from './model-server.mjs'
import pkg from '../package.json' with { type: 'json' }

// The self-extracting launcher starts a second process. Attach to Chromium via
// its temporary debugging port so the test exercises the distributed EXE itself.
async function launch(folder, check) {
  const portFile = join(folder, 'ClineGUI-Data', 'DevToolsActivePort')
  await rm(portFile, { force: true })
  console.log('Launching portable EXE in', folder)
  const child = spawn(join(folder, 'ClineGUI.exe'), ['--remote-debugging-port=0'], { stdio: 'ignore' })
  const exit = once(child, 'exit')
  try {
    let port
    for (let i = 0; i < 300 && child.exitCode === null; i++) {
      const file = await readFile(portFile, 'utf8').catch(() => '')
      if (file.split('\n')[1]) {
        port = Number(file.split('\n')[0])
        break
      }
      await delay(200)
    }
    assert.ok(port, 'Portable browser did not open its profile, exit code ' + child.exitCode)
    console.log('Connecting to the portable browser')
    const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { timeout: 15000 })
    const [context] = browser.contexts()
    const page = context.pages()[0] ?? (await context.waitForEvent('page', { timeout: 15000 }))
    page.setDefaultTimeout(15000)
    await page
      .locator('.brand')
      .getByText('v' + pkg.version, { exact: true })
      .waitFor()
    console.log('Application ready', page.url())
    try {
      await check(page)
    } catch (error) {
      console.log((await page.locator('body').innerText()).slice(0, 800))
      throw error
    }
    console.log('Closing the portable app')
    await page.close()
    const [code] = await Promise.race([exit, delay(15000, ['launcher still running'], { ref: false })])
    assert.equal(code, 0)
  } finally {
    if (child.exitCode === null && child.pid) {
      // The launcher owns the Electron process and any Chromium helpers.
      if (process.platform === 'win32') {
        spawnSync('tasklist', ['/FI', 'IMAGENAME eq ClineGUI.exe', '/V'], { stdio: 'inherit' })
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeout: 5000 })
      } else child.kill()
    }
  }
}

test('portable EXE keeps profiles and chat after moving its folder', { timeout: 180000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ClineGUI portable-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const folder = join(root, 'First copy')
  const moved = join(root, 'Moved copy')
  const workspace = join(root, 'workspace')
  const data = join(folder, 'ClineGUI-Data')
  const server = await startModelServer(t)
  await mkdir(workspace)
  await mkdir(data, { recursive: true })
  await copyFile(process.env.GUI_BINARY, join(folder, 'ClineGUI.exe'))
  // Supply a workspace without interacting with the native folder picker.
  await writeFile(join(data, 'settings.json'), JSON.stringify({ values: { folder: workspace } }))
  const task = 'Portable test question'
  await launch(folder, async (page) => {
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    await click('Set up model')
    await page.getByPlaceholder('https://server.example/v1').fill(server.url)
    await page.getByPlaceholder('Model ID').fill('test')
    await click('Save settings')
    await page.locator('dialog').waitFor({ state: 'detached' })
    await page.getByLabel('Prompt', { exact: true }).fill(task)
    await click('Send')
    await page.getByText('Hello developer', { exact: true }).waitFor()
    await page.locator('.task .nav').filter({ hasText: task }).waitFor()
  })
  const settings = JSON.parse(await readFile(join(data, 'settings.json'), 'utf8'))
  assert.equal(settings.values.profiles[0].url, server.url)
  assert.ok(settings.startersInstalled)
  await rename(folder, moved)
  await launch(moved, async (page) => {
    await page.locator('.task .nav').filter({ hasText: task }).click()
    await page.getByText('Hello developer', { exact: true }).waitFor()
    await page.getByLabel('Prompt', { exact: true }).fill('Follow up')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText('Hello developer', { exact: true }).nth(1).waitFor()
    await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
  })
  assert.equal(server.requests.length, 2)
  assert.ok(server.requests[1].messages.some((m) => m.content === task))
  await assert.rejects(access(folder), { code: 'ENOENT' })
})

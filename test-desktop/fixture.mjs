import { test } from 'node:test'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { startModelServer } from './model-server.mjs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'

// Each scenario owns its model, repository, Electron process and profile.
export function desktop(name, run, { fresh = false, proxy = false } = {}) {
  test(name, { timeout: 75000 }, async (t) => {
    const folder = await mkdtemp(join(tmpdir(), 'clinegui-'))
    const profile = join(folder, '.git', 'profile')
    const library = join(profile, 'cline')
    let app
    t.after(async () => {
      try {
        await app?.close()
      } finally {
        await rm(folder, { recursive: true, force: true, maxRetries: 3 })
      }
    })
    await writeFile(join(folder, 'sample.cpp'), 'int main() { return 7; }')
    await writeFile(join(folder, 'hello.md'), '# Hello')
    const git = (...args) => execFileSync('git', args, { cwd: folder })
    git('init', '-q')
    git('add', 'hello.md')
    git('-c', 'user.name=Tester', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Initial')
    const server = await startModelServer(t)
    const pageErrors = []
    async function launch() {
      app = await _electron.launch({
        executablePath: process.env.GUI_BINARY || 'node_modules/electron/dist/electron',
        args: [
          ...(process.env.GUI_BINARY ? [] : ['.']),
          '--user-data-dir=' + profile,
          ...(proxy ? ['--proxy-pac-url=' + new URL('/proxy.pac', server.url).href] : []),
        ],
        timeout: 15000,
      })
      const page = await app.firstWindow()
      page.setDefaultTimeout(7500)
      page.on('pageerror', (err) => pageErrors.push(err.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.error(msg.text())
      })
      await app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      }, folder)
      return page
    }
    const page = await launch()
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()

    const prompt = page.getByLabel('Prompt', { exact: true })
    const ready = () => page.getByRole('button', { name: 'Send', exact: true }).waitFor()
    const send = async (text) => {
      await prompt.fill(text)
      await click('Send')
    }
    async function restart(prepare) {
      await app.close()
      await prepare?.()
      return launch()
    }
    try {
      await prompt.waitFor()
      if (!fresh) {
        // Only the connection scenario needs to exercise the full settings form.
        await page.evaluate(async (url) => {
          await window.desktop.call('save', {
            profiles: [
              {
                id: 'local',
                provider: 'openai-compatible',
                name: 'Local',
                url,
                model: 'test',
                planModel: 'other',
                headers: [{ name: 'X-Tenant', value: 'alpha-private' }],
                advanced: {
                  temperature: 0.42,
                  contextWindow: 32000,
                  maxTokensPerTurn: 1234,
                  reasoningEffort: 'high',
                  compaction: 'basic',
                },
              },
            ],
            selected: 'local',
            keys: { local: 'dummy' },
            approval: 'read',
            theme: 'dark',
          })
        }, server.url)
        await page.reload()
        await page.getByRole('button', { name: 'test', exact: true }).waitFor()
        await click('Open folder')
        await page.locator('main .crumb:enabled').waitFor()
      }
      await run({ app, page, click, folder, library, server, git, prompt, ready, send, restart })
      assert.equal(git('for-each-ref', 'refs/cline/').toString(), '')
      assert.equal(git('stash', 'list').toString(), '')
      assert.deepEqual(pageErrors, [])
    } catch (e) {
      if (!page.isClosed()) console.error((await page.locator('body').innerText()).slice(0, 1200))
      throw e
    }
  })
}

import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkPdfPreview(app, page, name) {
  const preview = page.getByRole('dialog', { name: 'PDF preview' })
  await preview.getByText(name, { exact: true }).waitFor()
  const src = await preview.locator('iframe').getAttribute('src')
  assert.match(src, /^blob:/)
  // Check that Chromium actually started its PDF viewer inside the frame.
  let loaded = false
  for (let n = 0; n < 60; n++) {
    loaded = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.mainFrame.framesInSubtree.some((frame) =>
        frame.url.startsWith('chrome-extension://'),
      ),
    )
    if (loaded) break
    await delay(100)
  }
  assert.ok(loaded, 'Expected the built-in PDF viewer')
  if (process.env.CAPTURE) {
    await delay(600)
    await page.screenshot({ path: 'release/pdf-preview.png' })
  }
  await preview.getByRole('button', { name: 'Close preview' }).click()
  await preview.waitFor({ state: 'detached' })
}

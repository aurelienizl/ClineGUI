import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'

test('the real renderer builds with editor, terminal and diff split from startup', async () => {
  const { output } = await build({ logLevel: 'error', build: { write: false } })
  const chunks = output.filter((file) => file.type === 'chunk')
  assert.ok(chunks.some((file) => file.isEntry))
  for (const component of ['Editor', 'Terminal', 'CheckpointDiff']) {
    assert.ok(
      chunks.some(
        (file) => file.isDynamicEntry && file.facadeModuleId?.endsWith('/' + component + '.svelte'),
      ),
      component,
    )
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, open, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listEntries, readDocument, saveDocument } from '../src/desktop/workspace.ts'

async function workspace(t) {
  const folder = await mkdtemp(join(tmpdir(), 'clinegui-files-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  return folder
}

test('workspace lists directories first and preserves Unicode, BOM and CRLF', async (t) => {
  const folder = await workspace(t)
  const text = '\ufeffcafé\r\n'
  await mkdir(join(folder, 'z'))
  await writeFile(join(folder, 'a b.txt'), text)
  assert.deepEqual(await listEntries(folder, ''), [
    { path: 'z', directory: true },
    { path: 'a b.txt', directory: false },
  ])
  await saveDocument(folder, { path: 'a b.txt', before: text, after: text + 'two' })
  assert.equal(await readDocument(folder, 'a b.txt'), text + 'two')
})

test('overlapping saves detect stale edits and a conflict does not block later saves', async (t) => {
  const folder = await workspace(t)
  const path = 'draft.md'
  await writeFile(join(folder, path), 'draft')
  const write = (before, after) => saveDocument(folder, { path, before, after })
  const first = write('draft', 'one')
  const stale = write('draft', 'two')
  await first
  await assert.rejects(stale, /changed on disk/)
  assert.equal(await readDocument(folder, path), 'one')
  await write('one', 'three')
  assert.equal(await readDocument(folder, path), 'three')
})

test('invalid editor inputs leave the original document unchanged', async (t) => {
  const folder = await workspace(t)
  const path = 'notes'
  await writeFile(join(folder, path), 'safe')
  await assert.rejects(saveDocument(folder, { path, after: 'incomplete request' }), /Reload/)
  await assert.rejects(readDocument(folder, '..'), /containing folder/)
  await assert.rejects(readDocument(folder, '.'), /regular file/)
  for (const after of ['\0', 'é'.repeat(2 * 1024 * 1024)]) {
    await assert.rejects(saveDocument(folder, { path, before: 'safe', after }), /Binary|3 MiB/)
  }
  assert.equal(await readDocument(folder, path), 'safe')
  await writeFile(join(folder, path), Buffer.from([255]))
  await assert.rejects(readDocument(folder, path), { code: 'ERR_ENCODING_INVALID_ENCODED_DATA' })
})

test('a failed flush preserves the original and a later save keeps executable permissions', async (t) => {
  const folder = await workspace(t)
  const path = 'build.sh'
  const target = join(folder, path)
  await writeFile(target, 'previous', { mode: 0o750 })
  const mode = (await stat(target)).mode
  const handle = await open(target, 'r')
  await handle.close()
  t.mock.method(
    Object.getPrototypeOf(handle),
    'sync',
    async () => {
      throw Object.assign(Error('no space'), { code: 'ENOSPC' })
    },
    { times: 1 },
  )
  const save = () => saveDocument(folder, { path, before: 'previous', after: 'new' })
  await assert.rejects(save(), /disk is full/)
  assert.equal(await readDocument(folder, path), 'previous')
  assert.deepEqual(await readdir(folder), [path])
  await save()
  assert.equal(await readDocument(folder, path), 'new')
  assert.equal((await stat(target)).mode, mode)
})

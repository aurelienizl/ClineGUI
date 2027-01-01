import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, open, readdir, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  listEntries,
  openCitation,
  readDocument,
  readPreview,
  saveDocument,
} from '../src/desktop/workspace.ts'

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

test('PDF preview checks the workspace boundary and has its own file size limit', async (t) => {
  const folder = await workspace(t)
  const pdf = join(folder, 'large.pdf')
  await writeFile(pdf, '%PDF-1.7')
  await truncate(pdf, 4 * 1024 * 1024)
  assert.equal((await readPreview(folder, 'large.pdf')).length, 4 * 1024 * 1024)
  await truncate(pdf, 32 * 1024 * 1024 + 1)
  await assert.rejects(readPreview(folder, 'large.pdf'), /32 MiB/)
  const other = await workspace(t)
  await symlink(pdf, join(other, 'link.pdf'))
  await assert.rejects(readPreview(other, 'link.pdf'), /containing folder/)
})

test('file citations open only directories externally', async (t) => {
  const folder = await workspace(t)
  const opened = []
  const open = (href) =>
    openCitation(folder, href, async (path) => {
      opened.push(path)
      return ''
    })
  for (const bad of [
    '../outside',
    'a/%2e%2e/test',
    '/root',
    '%2fetc',
    'https://example.org',
    'file:///home',
    'C:\\repo\\file',
    '\\\\server\\path',
    '%5c%5chost',
    'test%00',
    'test%ff',
    'a#L0',
    'a#L2-L1',
    'a#L999999999999999999999',
    'a?query',
    'a%3Astream',
    'javascript:alert(1)',
  ])
    await assert.rejects(open(bad), /workspace-relative/)
  const reports = join(folder, 'reports')
  await mkdir(reports)
  const name = 'café #1.md'
  await writeFile(join(reports, name), 'text')
  assert.deepEqual(await open('./reports/caf%C3%A9%20%231.md#L3-L5'), {
    path: join('reports', name),
    range: { start: 3, end: 5 },
  })
  await assert.rejects(open('gone.md'), /File not found/)
  const script = join(folder, 'run.sh')
  await writeFile(script, 'echo test', { mode: 0o755 })
  assert.equal((await open('run.sh')).path, 'run.sh')
  await symlink(script, join(folder, 'fake.pdf'))
  await assert.rejects(open('fake.pdf'), /File type/)
  await assert.rejects(readPreview(folder, 'fake.pdf'), /Unsupported/)
  await symlink(await workspace(t), join(folder, 'outside'))
  await assert.rejects(open('outside/'), /containing folder/)
  await writeFile(join(folder, 'executable.pdf'), 'test', { mode: 0o755 })
  await assert.rejects(readPreview(folder, 'executable.pdf'), /PDF header/)
  assert.deepEqual(opened, [])
  const pdf = join(reports, 'example.PDF')
  const image = join(reports, 'image.png')
  const content = Buffer.from('%PDF-1.7\n\0binary')
  await writeFile(pdf, content)
  await writeFile(image, 'test')
  await assert.rejects(open('reports/example.PDF#L1'), /text file/)
  await assert.rejects(
    openCitation(folder, 'reports/', async () => 'no handler'),
    /system viewer/,
  )
  await open('reports/')
  const report = await open('reports/example.PDF')
  assert.equal(report.path, join('reports', 'example.PDF'))
  assert.deepEqual(await readPreview(folder, report.path), content)
  await assert.rejects(open('reports/image.png#L1'), /text file/)
  const picture = await open('reports/image.png')
  assert.equal(picture.path, join('reports', 'image.png'))
  assert.deepEqual(await readPreview(folder, picture.path), Buffer.from('test'))
  await symlink(script, join(folder, 'fake.png'))
  await assert.rejects(readPreview(folder, 'fake.png'), /Unsupported/)
  assert.deepEqual(opened, [reports])
})

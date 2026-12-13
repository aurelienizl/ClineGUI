import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createCheckpointComparePlan, type ClineCore } from '@cline/sdk'
import type { Checkpoint, Diff } from '../shared/api'

const execute = promisify(execFile)
const batchSize = 32
const maxPreview = 512 * 1024
type Target = Checkpoint & { cwd: string }
const git = async (cwd: string, ...args: string[]) =>
  (await execute('git', args, { cwd, windowsHide: true, maxBuffer: 32 * 1024 * 1024 })).stdout
const records = (output: string) => output.split('\0').filter(Boolean)
type Entry = { name: string; blob?: string; stamp: string; size: number; regular: boolean }
let comparisonId = 0
let current: { revision: string; entries: Entry[]; root: string } | undefined

async function fileState(path: string) {
  const info = await lstat(path, { bigint: true }).catch((e) => {
    if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e
  })
  return {
    stamp: info ? [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') : 'missing',
    size: Number(info?.size ?? 0),
    regular: !info || info.isFile(),
  }
}

// Git reports every untracked path, even when it already existed in the
// checkpoint. Compare those overlapping blobs in bounded batches.
async function matchesBlob(file: string, blob: string, size: number) {
  const hash = createHash(blob.length === 64 ? 'sha256' : 'sha1').update('blob ' + size + '\0')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex') === blob
}

// Keep the full file contents out of IPC. Compare tracked paths against the
// checkpoint tree, including Cline's separate stash parent for untracked files.
export async function compare(core: ClineCore, target: Target) {
  const id = ++comparisonId
  const session = await core.get(target.sessionId)
  if (!session || session.cwd !== target.cwd) throw Error('Checkpoint belongs to another workspace.')
  const {
    checkpoint: { ref, kind },
  } = createCheckpointComparePlan({ ...target, session })
  const root = (await git(target.cwd, 'rev-parse', '--show-toplevel')).trimEnd()
  const [raw, others, parents] = await Promise.all([
    git(root, 'diff', '--raw', '-z', '--no-abbrev', '--no-renames', ref, '--'),
    git(root, 'ls-files', '--others', '--exclude-standard', '-z'),
    git(root, 'rev-list', '--parents', '-1', ref),
  ])
  const paths = new Map<string, string | undefined>()
  const tracked = records(raw)
  for (let i = 0; i < tracked.length; i += 2) {
    const header = tracked[i]
    const path = tracked[i + 1]
    if (!header?.startsWith(':') || !path) throw Error('Incomplete Git diff record.')
    const [mode, , oid] = header.slice(1).split(' ')
    paths.set(path, mode === '000000' || mode === '160000' ? undefined : oid)
  }
  const untracked = new Set(records(others))
  for (const name of untracked) if (!paths.has(name)) paths.set(name, undefined)
  const third = parents.trim().split(' ')[3]
  if (third && kind !== 'commit') {
    for (const row of records(await git(root, 'ls-tree', '-r', '-z', third))) {
      const tab = row.indexOf('\t')
      if (tab < 0) throw Error('Incomplete Git tree record.')
      const meta = row.slice(0, tab)
      const name = row.slice(tab + 1)
      if (!paths.get(name)) {
        paths.set(name, meta.split(' ')[2])
        untracked.add(name)
      }
    }
  }
  const names = [...paths.keys()].sort()
  const entries: Entry[] = []
  const hash = createHash('sha256').update(
    JSON.stringify([target.sessionId, target.checkpointRunCount, root, ref]),
  )
  for (let start = 0; start < names.length; start += batchSize) {
    const batch = await Promise.all(
      names.slice(start, start + batchSize).map(async (name) => {
        const path = join(root, name)
        const state = await fileState(path)
        const blob = paths.get(name)
        if (
          state.regular &&
          state.stamp !== 'missing' &&
          blob &&
          untracked.has(name) &&
          (await matchesBlob(path, blob, state.size))
        )
          return
        return { name, blob, ...state }
      }),
    )
    for (const entry of batch) {
      if (!entry) continue
      hash.update(JSON.stringify(entry))
      entries.push(entry)
    }
  }
  const revision = hash.digest('hex')
  if (id === comparisonId) current = { revision, entries, root }
  return { revision, files: entries.map((e) => e.name) }
}

export async function preview(revision: string, index: number): Promise<Diff> {
  const entry = current?.entries[index]
  if (!current || current.revision !== revision || !entry)
    throw Error('This comparison expired. Refresh the file list.')
  const { root } = current
  const { name, blob, size, regular } = entry
  if (!regular) throw Error('This change is not a regular file.')
  if (size > maxPreview || (blob && Number(await git(root, 'cat-file', '-s', blob)) > maxPreview))
    throw Error('Preview omitted for files over 512 KiB.')
  const path = join(root, name)
  if ((await fileState(path)).stamp !== entry.stamp)
    throw Error('File changed during review. Refresh the comparison.')
  const [leftContent, rightContent] = await Promise.all([
    blob ? git(root, 'cat-file', 'blob', blob) : '',
    entry.stamp === 'missing' ? '' : readFile(path, 'utf8'),
  ])
  if (leftContent.includes('\0') || rightContent.includes('\0'))
    throw Error('Binary file. No text preview available.')
  return { leftContent, rightContent, filePath: name }
}

// Revalidate the exact comparison the user approved in the worker, immediately
// before restoring. Returning a changed comparison requires fresh confirmation.
export async function restore(core: ClineCore, { revision, ...target }: Target & { revision: string }) {
  const latest = await compare(core, target)
  if (latest.revision !== revision) return latest
  await core.restore({ ...target, restore: { messages: false, workspace: true } })
  current = undefined
  return null
}

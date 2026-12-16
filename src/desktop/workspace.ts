import { writeAtomic } from '../shared/atomic-write.ts'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createWriteQueue } from '../shared/write-queue.ts'
import type { Commands, Entry } from '../shared/api'

const maxFileSize = 3 * 1024 * 1024

async function resolveEntry(folder: string, path: string) {
  if (!folder) throw Error('Choose a workspace first.')
  const target = await realpath(resolve(folder, path))
  const fromRoot = relative(folder, target)
  if (isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith('..' + sep))
    throw Error('Open the containing folder as a workspace to edit this file.')
  return target
}

export async function listEntries(folder: string, path: string): Promise<Entry[]> {
  const entries = await readdir(await resolveEntry(folder, path), { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() || entry.isDirectory())
    .map((entry) => ({ path: join(path, entry.name), directory: entry.isDirectory() }))
    .sort((a, b) => Number(b.directory) - Number(a.directory) || a.path.localeCompare(b.path))
}

function checkSize(bytes: number) {
  if (bytes > maxFileSize) throw Error('The editor supports text files up to 3 MiB.')
}

async function readText(target: string) {
  const info = await stat(target)
  if (!info.isFile()) throw Error('Choose a regular file to edit.')
  checkSize(info.size)
  const raw = await readFile(target)
  if (raw.includes(0)) throw Error('Binary files cannot be edited.')
  // Keep the BOM in the document so saving round-trips the original encoding.
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
}

export async function readDocument(folder: string, path: string) {
  return readText(await resolveEntry(folder, path))
}

// Serialize the read/compare/write sequence across editor instances.
const enqueue = createWriteQueue()
export function saveDocument(folder: string, { path, before, after }: Commands['write'][0]) {
  return enqueue(async () => {
    if (typeof before !== 'string') throw Error('Reload the file before saving.')
    checkSize(Buffer.byteLength(before))
    checkSize(Buffer.byteLength(after))
    if (before.includes('\0') || after.includes('\0')) throw Error('Binary files cannot be edited.')
    const target = await resolveEntry(folder, path)
    await writeAtomic(target, after, before)
  })
}

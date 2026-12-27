import { imageFile, parseCitation, pdfFile, type Citation } from '../shared/citation.ts'
import { writeAtomic } from '../shared/atomic-write.ts'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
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

// Only this path can hand a model-provided destination to the system viewer.
export async function openCitation(
  folder: string,
  href: string,
  openPath: (target: string) => Promise<string>,
): Promise<Citation | null> {
  const citation = parseCitation(href)
  if (!citation) throw Error('Use a workspace-relative file link.')
  const { path, range } = citation
  const target = await resolveEntry(folder, path).catch((error) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR')
      throw Error('File not found in workspace: ' + path)
    throw error
  })
  const info = await stat(target)
  if (!info.isDirectory()) {
    if (!info.isFile() || path.endsWith('/')) throw Error('Expected a regular file or folder.')
    if (!imageFile.test(path)) {
      const pdf = pdfFile.test(path)
      if (pdf !== pdfFile.test(target)) throw Error('Expected a PDF file.')
      if (pdf && range) throw Error('Line links require a text file.')
      if (!pdf) checkSize(info.size)
      return { path: relative(folder, target), range }
    }
    if (
      extname(target).toLowerCase() !== extname(path).toLowerCase() ||
      (process.platform !== 'win32' && info.mode & 0o111)
    )
      throw Error('Cannot open this file in an external viewer.')
  }
  if (range) throw Error('Line links require a text file.')
  const problem = await openPath(target)
  if (problem) throw Error('Could not open ' + path + ' with the system viewer.')
  return null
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

// Match the bundled compiler's maximum PDF output. Never expose a file URL to the renderer.
export async function readPdf(folder: string, path: string) {
  const target = await resolveEntry(folder, path)
  const info = await stat(target)
  if (!info.isFile() || !pdfFile.test(target)) throw Error('Expected a PDF file.')
  if (info.size > 32 * 1024 * 1024) throw Error('PDF preview supports files up to 32 MiB.')
  const raw = await readFile(target)
  if (raw.toString('latin1', 0, 5) !== '%PDF-') throw Error('This file has no PDF header.')
  return raw
}

export async function readDocument(folder: string, path: string) {
  const target = await resolveEntry(folder, path)
  const info = await stat(target)
  if (!info.isFile()) throw Error('Choose a regular file to edit.')
  checkSize(info.size)
  const raw = await readFile(target)
  if (raw.includes(0)) throw Error('Binary files cannot be edited.')
  // Keep the BOM in the document so saving round-trips the original encoding.
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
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

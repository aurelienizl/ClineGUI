import { lstat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

export class LinkedInstruction extends Error {}

export async function checkPath(base: string, path: string) {
  // Never follow a symlink outside the managed directories on a write.
  let current = base
  for (const part of ['', ...relative(base, path).split(sep)]) {
    current = join(current, part)
    const info = await lstat(current).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (info?.isSymbolicLink())
      throw new LinkedInstruction('Edit linked instructions in their source directory.')
  }
}

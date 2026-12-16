import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, open, readFile, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

// Stage beside the destination so a short write or a full disk leaves the
// original untouched. Callers serialize writes to the same resource.
export async function writeAtomic(target: string, text: string, before?: string) {
  const temp = join(dirname(target), '.clinegui-' + randomUUID() + '.tmp')
  let created = false
  try {
    const file = await open(temp, 'wx', 0o600)
    created = true
    try {
      await file.writeFile(text)
      await file.sync()
      if (before !== undefined) {
        // Check for external edits after the slowest part of the save.
        const current = await lstat(target)
        if (
          !current.isFile() ||
          current.size !== Buffer.byteLength(before) ||
          !(await readFile(target)).equals(Buffer.from(before))
        )
          throw Error('File changed on disk. Reload before saving.')
        await access(target, constants.W_OK)
        if (process.platform !== 'win32') await file.chmod(current.mode & 0o777)
      }
    } finally {
      await file.close()
    }
    await rename(temp, target)
  } catch (error) {
    if (created) await unlink(temp).catch(() => {})
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC')
      throw Error('The disk is full. Free some space and save again. The original file is unchanged.')
    throw error
  }
}

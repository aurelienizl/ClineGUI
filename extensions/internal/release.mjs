import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

// Each target specifies the release asset, SHA-256 and optional archive root.
export function release(repo, version, targets, { bin = '', notices = ['LICENSE.txt'] } = {}) {
  const name = basename(repo)
  const url = 'https://github.com/' + repo
  async function fetchAsset(platform) {
    const [file, hash] = targets[platform]
    const cache = resolve(
      process.env.EXTENSION_BUILD_CACHE || join(homedir(), '.cache', 'clinegui'),
      name,
      version,
    )
    const path = join(cache, file)
    const valid = (bytes) => createHash('sha256').update(bytes).digest('hex') === hash
    try {
      if (valid(await readFile(path))) return path
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const response = await fetch(url + '/releases/download/v' + version + '/' + file)
    if (!response.ok) throw Error(file + ' download failed with HTTP ' + response.status)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!valid(bytes)) throw Error('Checksum mismatch for ' + file)
    await mkdir(cache, { recursive: true })
    const temp = await mkdtemp(join(cache, 'fetch-'))
    try {
      await writeFile(join(temp, file), bytes)
      await rename(join(temp, file), path)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
    return path
  }

  async function build({ platform, cli, licenses }) {
    const path = await fetchAsset(platform)
    const folder = targets[platform][2]
    const binary = name + (platform === 'windows' ? '.exe' : '')
    await mkdir(cli, { recursive: true })
    const target = join(cli, binary)
    const temp = await mkdtemp(join(tmpdir(), name + '-'))
    try {
      if (folder) {
        if (process.platform !== 'win32' && path.endsWith('.zip'))
          execFileSync('7z', ['x', path], { cwd: temp })
        else execFileSync('tar', ['-xf', path], { cwd: temp })
      }
      const root = folder ? join(temp, folder) : join(import.meta.dirname, '..', name)
      await copyFile(folder ? join(root, bin, binary) : path, target)
      if (platform === 'linux') await chmod(target, 0o755)
      await mkdir(licenses, { recursive: true })
      for (const file of notices)
        await copyFile(join(root, file), join(licenses, name + '-' + basename(file, '.txt') + '.txt'))
      await writeFile(join(licenses, name + '-source.txt'), url + '/tree/v' + version + '\n')
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }

  async function preload() {
    for (const platform of Object.keys(targets)) await fetchAsset(platform)
  }
  return { build, preload }
}

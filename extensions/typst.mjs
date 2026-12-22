import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const version = '0.15.1'
const releases = {
  linux: [
    'x86_64-unknown-linux-musl',
    '.tar.xz',
    'a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c',
  ],
  windows: [
    'x86_64-pc-windows-msvc',
    '.zip',
    '19ce3551153c2fe7ee9fa2f95208310c8f4d3209fedb699e0333faf8913f6736',
  ],
}

async function archive(platform) {
  const [target, suffix, hash] = releases[platform]
  const dir = 'typst-' + target
  const name = dir + suffix
  const cache = join(process.env.TYPST_BUILD_CACHE || join(homedir(), '.cache', 'clinegui'), version)
  const path = join(cache, name)
  const valid = (bytes) => createHash('sha256').update(bytes).digest('hex') === hash
  try {
    if (valid(await readFile(path))) return { path, dir }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const response = await fetch(
    'https://github.com/typst/typst/releases/download/v' + version + '/' + name,
  )
  if (!response.ok) throw Error('Typst download failed with HTTP ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!valid(bytes)) throw Error('Typst checksum mismatch for ' + name)
  await mkdir(cache, { recursive: true })
  const temp = await mkdtemp(join(cache, 'fetch-'))
  try {
    await writeFile(join(temp, name), bytes)
    await rename(join(temp, name), path)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  return { path, dir }
}

export async function stageCompiler(output, platform) {
  const { path, dir } = await archive(platform)
  const temp = await mkdtemp(join(tmpdir(), 'typst-'))
  try {
    if (process.platform !== 'win32' && platform === 'windows')
      execFileSync('7z', ['x', path], { cwd: temp })
    else execFileSync('tar', ['-xf', path], { cwd: temp })
    const binary = platform === 'windows' ? 'typst.exe' : 'typst'
    await copyFile(join(temp, dir, binary), join(output, 'bin', binary))
    if (platform === 'linux') await chmod(join(output, 'bin', binary), 0o755)
    await mkdir(join(output, 'licenses'), { recursive: true })
    for (const file of ['LICENSE', 'NOTICE'])
      await copyFile(join(temp, dir, file), join(output, 'licenses', 'typst-' + file + '.txt'))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

// Preload both targets for offline CI and cross compilation.
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename)
  for (const platform of Object.keys(releases)) await archive(platform)

import { execFileSync } from 'node:child_process'
import { cp, rm } from 'node:fs/promises'
import { build } from 'esbuild'
for (const [name, source] of Object.entries({
  main: 'desktop/main',
  preload: 'desktop/preload',
  worker: 'runtime/worker',
})) {
  const preload = name === 'preload'
  await build({
    entryPoints: ['src/' + source + '.ts'],
    platform: 'node',
    external: ['electron', '@cline/sdk'],
    bundle: true,
    target: 'node24',
    format: preload ? 'cjs' : 'esm',
    outfile: 'dist/' + name + (preload ? '.cjs' : '.mjs'),
  })
}

const platform = process.argv[2] ?? (process.platform === 'win32' ? 'windows' : process.platform)
if (!['linux', 'windows'].includes(platform))
  throw Error('Select linux or windows for the desktop build.')
execFileSync('make', ['-C', 'extensions', platform], { stdio: 'inherit' })
await rm('dist/defaults', { recursive: true, force: true })
await cp('extensions/dist/' + platform, 'dist/defaults', { recursive: true })

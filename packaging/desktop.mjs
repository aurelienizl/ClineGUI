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
    external: ['electron', '@cline/sdk', '@modelcontextprotocol/sdk'],
    bundle: true,
    target: 'node22',
    format: preload ? 'cjs' : 'esm',
    outfile: 'dist/' + name + (preload ? '.cjs' : '.mjs'),
  })
}

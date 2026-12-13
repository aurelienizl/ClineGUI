const { readFileSync, readdirSync, statSync } = require('node:fs')
const path = require('node:path')

module.exports = async ({ appOutDir, electronPlatformName }) => {
  const { listPackage, extractFile } = await import('@electron/asar')
  const archive = path.join(appOutDir, 'resources', 'app.asar')
  const names = listPackage(archive).map((name) => name.replaceAll('\\', '/'))
  const extra = names.find(
    (name) => !/^\/(dist|node_modules)(\/|$)|^\/package\.json$/.test(name) || /\/\.env($|\.)/.test(name),
  )
  if (extra) throw Error('Unexpected packaged file: ' + extra)
  const pkg = JSON.parse(extractFile(archive, 'package.json').toString())
  if (pkg.main !== 'dist/main.mjs' || pkg.version !== require('../package.json').version)
    throw Error('Incorrect entry point or version')

  const files = readdirSync('dist', { recursive: true })
    .map((name) => path.join('dist', name))
    .filter((name) => statSync(name).isFile())
  for (const entry of ['main.mjs', 'worker.mjs', 'preload.cjs', 'index.html']) {
    if (!files.includes(path.join('dist', entry))) throw Error('Missing build output: ' + entry)
  }
  for (const file of files) {
    if (!extractFile(archive, file).equals(readFileSync(file))) throw Error('Wrong contents: ' + file)
  }
  const native = electronPlatformName === 'linux' ? 'pty.node' : 'conpty.node'
  if (!names.some((name) => name.endsWith('/' + native)))
    throw Error('Missing terminal module ' + native)
  console.log('Checked', files.length, 'build files and terminal for', electronPlatformName)
}

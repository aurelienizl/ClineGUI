const { readFileSync, readdirSync, statSync } = require('node:fs')
const path = require('node:path')

module.exports = async ({ appOutDir, electronPlatformName }) => {
  const { listPackage, extractFile } = await import('@electron/asar')
  const archive = path.join(appOutDir, 'resources', 'app.asar')
  const names = listPackage(archive).map((name) => name.replaceAll('\\', '/'))
  const extra = names.find(
    (name) =>
      !/^\/(dist|node_modules)(\/|$)|^\/package\.json$/.test(name) ||
      name.startsWith('/dist/defaults/') ||
      /\/\.env($|\.)/.test(name),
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
    const relative = path.relative('dist', file)
    const external = relative.startsWith('defaults' + path.sep)
    const staged = external
      ? readFileSync(path.join(appOutDir, 'resources', relative))
      : extractFile(archive, file)
    if (!staged.equals(readFileSync(file))) throw Error('Wrong contents: ' + file)
  }
  const defaults = path.join(appOutDir, 'resources', 'defaults')
  const config = JSON.parse(readFileSync(path.join(defaults, 'config.json'), 'utf8'))
  const platform = electronPlatformName === 'win32' ? 'windows' : electronPlatformName
  if (config.platform !== platform) throw Error('Mismatched extension bundle for ' + platform)
  for (const { type, target } of config.servers) {
    if (type !== 'stdio' || !target.startsWith('./bin/')) continue
    const binary = readFileSync(path.join(defaults, target))
    const valid =
      platform === 'windows'
        ? target.endsWith('.exe') && binary.toString('ascii', 0, 2) === 'MZ'
        : binary.readUInt32BE(0) === 0x7f454c46 && statSync(path.join(defaults, target)).mode & 0o111
    if (!valid) throw Error('Incorrect executable for ' + platform + ' at ' + target)
  }
  const native = electronPlatformName === 'linux' ? 'pty.node' : 'conpty.node'
  if (!names.some((name) => name.endsWith('/' + native)))
    throw Error('Missing terminal module ' + native)
  console.log('Checked', files.length, 'build files and terminal for', electronPlatformName)
}

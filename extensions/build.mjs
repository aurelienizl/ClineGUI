import { stageCompiler } from './typst.mjs'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, posix, resolve, win32 } from 'node:path'

async function entries(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return []
  }
}

function validateServer(server, platform) {
  const { name } = server
  const fields = ['name', 'type', 'target', 'enabled', 'timeout', 'args', 'cwd']
  const { target, cwd = '', args = [], enabled = true } = server
  if (
    Object.keys(server).some((key) => !fields.includes(key)) ||
    typeof enabled !== 'boolean' ||
    !Array.isArray(args) ||
    [target, cwd, ...args].some((v) => typeof v !== 'string' || v.includes('\0'))
  )
    throw Error('Invalid MCP registration: ' + name)
  if (!['stdio', 'streamableHttp', 'sse'].includes(server.type) || !target || target.trim() !== target)
    throw Error('Invalid MCP transport or target for ' + name)
  if (cwd && !(platform === 'windows' ? win32 : posix).isAbsolute(cwd))
    throw Error('Expected an absolute working directory for ' + name)
  if (server.type !== 'stdio') {
    const url = URL.parse(target)
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.hash)
      throw Error('Invalid MCP URL for ' + name)
  }
  if (
    server.timeout !== undefined &&
    (!Number.isSafeInteger(server.timeout) || server.timeout < 1 || server.timeout > 2147483)
  )
    throw Error('Invalid MCP timeout for ' + name)
}

// Generate the runtime manifest from the distribution tree. Only registration
// data, binaries and instruction files belong in the installed application.
export async function stageExtensions(source, output, platform) {
  if (!['linux', 'windows'].includes(platform)) throw Error('Select linux or windows.')
  const servers = []
  const files = []
  const binaries = new Set()
  await rm(output, { recursive: true, force: true })
  await mkdir(output, { recursive: true })

  for (const entry of await entries(join(source, 'mcp'))) {
    if (!entry.isDirectory()) continue
    const name = entry.name
    const dir = join(source, 'mcp', name)
    const server = { ...JSON.parse(await readFile(join(dir, 'server.json'), 'utf8')), name }
    if (!/^[\w-]+$/.test(name) || servers.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      throw Error('Invalid or duplicate MCP name: ' + name)
    validateServer(server, platform)
    servers.push(server)
    const sources = (await entries(dir)).filter((file) => file.isFile()).map((file) => file.name)
    if (sources.includes('NOTICE.txt')) {
      await mkdir(join(output, 'licenses'), { recursive: true })
      await copyFile(join(dir, 'NOTICE.txt'), join(output, 'licenses', name + '.txt'))
    }
    if (server.type !== 'stdio' || !server.target.startsWith('./')) continue
    const binary = /^\.\/bin\/([\w-]+)$/.exec(server.target)?.[1]
    if (!binary || binaries.has(binary.toLowerCase()))
      throw Error('Invalid or duplicate MCP binary: ' + server.target)
    binaries.add(binary.toLowerCase())
    await mkdir(join(output, 'bin'), { recursive: true })
    if (!sources.includes('main.go')) throw Error('Missing main.go for MCP server ' + name)
    if (binary === 'typst-mcp') await stageCompiler(output, platform)
    if (platform === 'windows') server.target += '.exe'
    execFileSync(
      'go',
      ['build', '-trimpath', '-ldflags=-s -w', '-o', resolve(output, server.target), '.'],
      {
        cwd: dir,
        env: { ...process.env, GOOS: platform, GOARCH: 'amd64', CGO_ENABLED: '0' },
        stdio: 'inherit',
      },
    )
  }

  async function copyInstructions(folder) {
    for (const entry of await entries(join(source, folder))) {
      const file = folder + '/' + entry.name
      if (entry.isDirectory()) await copyInstructions(file)
      else if (entry.isFile() && (folder.startsWith('skills/') || file.endsWith('.md'))) {
        const path = join(output, 'instructions', file)
        await mkdir(dirname(path), { recursive: true })
        await copyFile(join(source, file), path)
        files.push(file)
      }
    }
  }
  for (const kind of ['rules', 'skills', 'workflows']) await copyInstructions(kind)
  servers.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const config = { platform, servers, files: files.sort() }
  await writeFile(join(output, 'config.json'), JSON.stringify(config, null, 2) + '\n')
  return config
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const platform = process.argv[2]
  const source = import.meta.dirname
  await stageExtensions(source, join(source, 'dist', platform), platform)
}

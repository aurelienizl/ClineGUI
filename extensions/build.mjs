import { execFileSync } from 'node:child_process'
import { copyFile, cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, posix, relative, resolve, sep, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'

async function entries(dir, recursive = false) {
  try {
    return (await readdir(dir, { recursive, withFileTypes: true })).filter(
      (e) => !e.name.startsWith('.'),
    )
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

async function* features(source) {
  const names = new Set()
  for (const entry of await entries(source)) {
    const name = entry.name
    if (!entry.isDirectory() || ['internal', 'dist', 'node_modules'].includes(name)) continue
    if (!/^[\w-]+$/.test(name) || names.has(name.toLowerCase()))
      throw Error('Invalid or duplicate extension name: ' + name)
    names.add(name.toLowerCase())
    const root = join(source, name)
    const items = (await entries(root)).filter((e) => !e.isSymbolicLink()).map((e) => e.name)
    const hooks = items.includes('build.mjs') ? await import(pathToFileURL(join(root, 'build.mjs'))) : {}
    yield { name, root, items, hooks }
  }
}

export async function stageExtensions(source, output, platform) {
  if (!['linux', 'windows'].includes(platform)) throw Error('Select linux or windows.')
  output = resolve(output)
  const servers = []
  const binaries = new Set()
  const instructions = join(output, 'instructions')
  const licenses = join(output, 'licenses')
  await rm(output, { recursive: true, force: true })
  await mkdir(output, { recursive: true })

  for await (const { name, root, items, hooks } of features(source)) {
    const skill = join(instructions, 'skills', name)
    if (items.includes('SKILL.md')) {
      await mkdir(skill, { recursive: true })
      await copyFile(join(root, 'SKILL.md'), join(skill, 'SKILL.md'))
      if (items.includes('assets'))
        await cp(join(root, 'assets'), join(skill, 'assets'), {
          recursive: true,
          filter: async (path) =>
            !basename(path).startsWith('.') && !(await lstat(path)).isSymbolicLink(),
        })
    }
    for (const kind of ['rule', 'workflow']) {
      const file = kind + '.md'
      if (!items.includes(file)) continue
      const folder = join(instructions, kind + 's')
      await mkdir(folder, { recursive: true })
      await copyFile(join(root, file), join(folder, name + '.md'))
    }
    await hooks.build?.({ platform, skill, cli: join(output, 'cli'), licenses })
    if (!items.includes('mcp')) continue
    const dir = join(root, 'mcp')
    const server = { ...JSON.parse(await readFile(join(dir, 'server.json'), 'utf8')), name }
    validateServer(server, platform)
    servers.push(server)
    const sources = (await entries(dir)).filter((file) => file.isFile()).map((file) => file.name)
    if (sources.includes('NOTICE.txt')) {
      await mkdir(licenses, { recursive: true })
      await copyFile(join(dir, 'NOTICE.txt'), join(licenses, name + '.txt'))
    }
    if (server.type !== 'stdio' || !server.target.startsWith('./')) continue
    const binary = /^\.\/bin\/([\w-]+)$/.exec(server.target)?.[1]
    if (!binary || binaries.has(binary.toLowerCase()))
      throw Error('Invalid or duplicate MCP binary: ' + server.target)
    binaries.add(binary.toLowerCase())
    await mkdir(join(output, 'bin'), { recursive: true })
    if (!sources.includes('main.go')) throw Error('Missing main.go for MCP server ' + name)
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

  const files = []
  for (const file of await entries(instructions, true)) {
    if (file.isFile())
      files.push(relative(instructions, join(file.parentPath, file.name)).split(sep).join('/'))
  }
  servers.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const config = { platform, servers, files: files.sort() }
  await writeFile(join(output, 'config.json'), JSON.stringify(config, null, 2) + '\n')
  return config
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const platform = process.argv[2]
  const source = import.meta.dirname
  if (platform === 'preload') {
    for await (const { hooks } of features(source)) await hooks.preload?.()
  } else await stageExtensions(source, join(source, 'dist', platform), platform)
}

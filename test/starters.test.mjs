import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, mkdir, readdir, writeFile, readFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { installStarters } from '../src/desktop/starters.ts'
import { resolveServer } from '../src/desktop/servers.ts'
import { stageExtensions } from '../extensions/build.mjs'

const temp = await mkdtemp(join(tmpdir(), 'distribution-'))
const bundle = join(temp, 'dist', 'linux')
before(async () => {
  // Exercise the standalone build with no app source or node_modules available.
  await cp('extensions', temp, { recursive: true, filter: (path) => basename(path) !== 'dist' })
  execFileSync('make', ['linux', 'windows'], { cwd: temp })
})
after(() => rm(temp, { recursive: true, force: true }))

async function workspace(t) {
  const folder = await mkdtemp(join(tmpdir(), 'example équipe-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  return folder
}

test('Make builds isolated x64 bundles with matching executable paths', async () => {
  for (const platform of ['linux', 'windows']) {
    const folder = join(temp, 'dist', platform)
    const config = JSON.parse(await readFile(join(folder, 'config.json'), 'utf8'))
    assert.deepEqual(Object.keys(config).sort(), ['files', 'platform', 'servers'])
    assert.equal(config.platform, platform)
    const ssh = config.servers.find((s) => s.name === 'ssh')
    const windows = platform === 'windows'
    assert.equal(ssh.target, windows ? './bin/ssh-mcp.exe' : './bin/ssh-mcp')
    const bytes = await readFile(join(folder, ssh.target))
    assert.match(await readFile(join(folder, 'licenses', 'ssh.txt'), 'utf8'), /golang.org\/x\/crypto/)
    if (windows) {
      assert.equal(bytes.toString('ascii', 0, 2), 'MZ')
      const pe = bytes.readUInt32LE(60)
      assert.equal(bytes.readUInt16LE(pe + 4), 0x8664)
    } else {
      assert.equal(bytes.readUInt32BE(0), 0x7f454c46)
      assert.equal(bytes.readUInt16LE(18), 62)
    }
    assert.deepEqual(config.files, [
      'rules/assistant.md',
      'skills/code-conformity/SKILL.md',
      'skills/code-review/SKILL.md',
      'skills/technical-documentation/SKILL.md',
    ])
    const suffix = windows ? '.exe' : ''
    assert.equal(config.servers.find((s) => s.name === 'typst').target, './bin/typst-mcp' + suffix)
    const compiler = await readFile(join(folder, 'bin', 'typst' + suffix))
    assert.equal(compiler.readUInt16BE(), windows ? 0x4d5a : 0x7f45)
    for (const file of ['LICENSE', 'NOTICE'])
      assert.ok((await readFile(join(folder, 'licenses', 'typst-' + file + '.txt'))).length)
    for (const file of config.files) await readFile(join(folder, 'instructions', file))
    assert.ok(!(await readdir(folder, { recursive: true })).some((path) => path.endsWith('.go')))
  }
})

test('bundled defaults preserve existing Markdown and server overrides', async (t) => {
  const root = await workspace(t)
  const { servers } = await installStarters(bundle, root, [])
  const server = servers.find((s) => s.name === 'ssh')
  const skills = await readdir(join(root, 'skills'))
  for (const name of ['code-review', 'code-conformity', 'technical-documentation'])
    assert.ok(skills.includes(name))
  await assert.rejects(readFile(join(bundle, 'bin', 'main.go')), /ENOENT/)
  assert.ok(server.enabled && !server.workspace)
  const { transport } = resolveServer(server, undefined, new Map()).registration
  assert.equal(transport.type, 'stdio')
  assert.match(transport.command, /ssh-mcp(\.exe)?$/)
  assert.equal(server.timeout, 30)
  assert.throws(
    () => resolveServer({ ...server, type: 'invalid' }, undefined, new Map()),
    /Unknown MCP transport/,
  )
  const path = join(root, 'rules', 'assistant.md')
  await writeFile(path, 'Custom instructions')
  const mine = { ...server, name: 'SSH', id: 'custom', enabled: false }
  const { servers: again } = await installStarters(bundle, root, [mine])
  assert.deepEqual(
    again.filter((s) => s.name.toLowerCase() === 'ssh'),
    [mine],
  )
  assert.equal(await readFile(path, 'utf8'), 'Custom instructions')
  await rm(join(root, 'skills'), { recursive: true })
  const outside = await workspace(t)
  await symlink(outside, join(root, 'skills'), process.platform === 'win32' ? 'junction' : 'dir')
  await installStarters(bundle, root, again)
  await assert.rejects(readFile(join(outside, 'code-review', 'SKILL.md')), /ENOENT/)
})

test('a different distribution can ship arbitrary instructions and standard MCP transports', async (t) => {
  const source = await workspace(t)
  const root = await workspace(t)
  const files = [
    'rules/style.md',
    'workflows/check.md',
    'skills/audit/SKILL.md',
    'skills/audit/guide.txt',
  ]
  for (const file of files) {
    const target = join(source, file)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, file)
  }
  const output = join(await workspace(t), 'defaults')
  const addServer = async (name, config) => {
    const dir = join(source, 'mcp', name)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'server.json'), JSON.stringify(config))
  }
  await addServer('metrics', { type: 'stdio', target: 'metrics', args: ['--local'], enabled: false })
  await stageExtensions(source, output, 'linux')
  const first = await installStarters(output, root, [])
  assert.equal(first.servers[0].enabled, false)
  assert.deepEqual(first.servers[0].args, ['--local'])
  for (const file of files) assert.equal(await readFile(join(root, file), 'utf8'), file)

  await rm(join(root, 'workflows', 'check.md'))
  const renamed = { ...first.servers[0], name: 'custom' }
  assert.equal(await installStarters(output, root, [renamed], first.installed), undefined)
  await writeFile(join(root, 'rules', 'style.md'), 'Customized')
  await mkdir(join(source, 'skills', 'logs'))
  await writeFile(join(source, 'skills', 'logs', 'SKILL.md'), 'Check logs')
  await addServer('issues', { type: 'streamableHttp', target: 'https://example.test/mcp' })
  await stageExtensions(source, output, 'linux')
  const { servers, installed } = await installStarters(output, root, [], first.installed)
  assert.deepEqual(
    servers.map((s) => s.name),
    ['issues'],
  )
  assert.equal(await readFile(join(root, 'rules', 'style.md'), 'utf8'), 'Customized')
  await assert.rejects(readFile(join(root, 'workflows', 'check.md')), /ENOENT/)
  assert.equal(await readFile(join(root, 'skills', 'logs', 'SKILL.md'), 'utf8'), 'Check logs')
  assert.equal(await installStarters(output, root, servers, installed), undefined)
  await stageExtensions(await workspace(t), output, 'linux')
  assert.deepEqual(await readdir(output), ['config.json'])
  assert.equal(await installStarters(output, root, []), undefined)
})

test('packaging rejects invalid MCP settings before shipping a broken profile', async (t) => {
  const source = await workspace(t)
  const output = join(await workspace(t), 'defaults')
  const dir = join(source, 'mcp', 'example')
  await mkdir(dir, { recursive: true })
  const config = join(dir, 'server.json')
  const stdio = { type: 'stdio', target: 'example' }
  for (const [server, expected] of [
    [{ type: 'streamableHttp', target: 'https://example.test/mcp', timeout: 0 }, /timeout/],
    [{ type: 'sse', target: 'file:///tmp/events' }, /URL/],
    [{ ...stdio, args: [123] }, /registration/],
    [{ ...stdio, cwd: 'relative' }, /working directory/],
    [{ ...stdio, target: './bin/../example' }, /binary/],
    [{ ...stdio, target: './bin/example' }, /Missing main.go/],
  ]) {
    await writeFile(config, JSON.stringify(server))
    await assert.rejects(stageExtensions(source, output, 'linux'), expected)
  }
})

test('upgrade preserves customized and untracked legacy files', async (t) => {
  const root = await workspace(t)
  const files = ['skills/disk-usage/SKILL.md', 'rules/engineering.md', 'workflows/change-review.md']
  for (const file of files) {
    await mkdir(dirname(join(root, file)), { recursive: true })
    await writeFile(join(root, file), 'user content')
  }
  const { installed } = await installStarters(bundle, root, [], files.slice(1))
  assert.ok(installed.includes('rules/assistant.md'))
  for (const file of files) assert.equal(await readFile(join(root, file), 'utf8'), 'user content')
})

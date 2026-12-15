import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installStarters } from '../src/desktop/starters.ts'
import { connectBuiltin } from '../src/runtime/builtins.ts'
import { resolveServer } from '../src/desktop/servers.ts'

async function workspace(t) {
  const folder = await mkdtemp(join(tmpdir(), 'example équipe-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  return folder
}

test('global starters preserve existing Markdown and server overrides on upgrade', async (t) => {
  const root = await workspace(t)
  const servers = await installStarters(root, [])
  assert.deepEqual(
    servers.map((s) => s.name),
    ['project-map', 'git-changes'],
  )
  for (const s of servers) {
    assert.ok(s.enabled && !s.workspace)
    assert.equal(resolveServer(s, undefined, new Map()).registration.builtin, s.name)
  }
  assert.throws(
    () => resolveServer({ ...servers[0], target: 'other' }, undefined, new Map()),
    /built-in/,
  )
  const path = join(root, 'rules', 'engineering.md')
  await writeFile(path, 'Custom instructions')
  const mine = { ...servers[0], name: 'Project-Map', id: 'custom', enabled: false }
  const again = await installStarters(root, [mine, servers[1]])
  assert.deepEqual(again, [mine, servers[1]])
  assert.equal(await readFile(path, 'utf8'), 'Custom instructions')
  await rm(join(root, 'skills'), { recursive: true })
  const outside = await workspace(t)
  await symlink(outside, join(root, 'skills'), 'dir')
  await installStarters(root, again)
  await assert.rejects(readFile(join(outside, 'trace-code', 'SKILL.md')), /ENOENT/)
})

async function caller(t, kind, folder) {
  const { provider, dispose } = await connectBuiltin(kind, folder)
  t.after(dispose)
  const [tool] = await provider.listTools(kind)
  assert.equal(tool.annotations.readOnlyHint, true)
  return async (args = {}) =>
    provider.callTool({ serverName: kind, toolName: tool.name, arguments: args })
}

test('project map returns module markers without reading contents or traversing linked folders', async (t) => {
  const folder = await workspace(t)
  await mkdir(join(folder, 'api', 'tests'), { recursive: true })
  await writeFile(join(folder, 'api', 'pyproject.toml'), 'secret-text')
  await mkdir(join(folder, 'node_modules'))
  await symlink(join(folder, 'api'), join(folder, 'linked'), 'dir')
  const map = await caller(t, 'project-map', folder)
  const result = await map()
  assert.equal(result, 'api/  pyproject.toml, tests/')
})

test('Git MCP reports staged and unstaged changes within the selected directory', async (t) => {
  const folder = await workspace(t)
  const sub = join(folder, 'module')
  await mkdir(sub)
  const changes = await caller(t, 'git-changes', sub)
  await assert.rejects(changes(), /Git could not read/)
  const git = (...args) => execFileSync('git', args, { cwd: folder })
  git('init', '-q')
  await writeFile(join(folder, 'outside'), 'private')
  await writeFile(join(sub, 'file'), 'initial')
  git('add', '.')
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Initial')
  await writeFile(join(folder, 'outside'), 'elsewhere')
  await writeFile(join(sub, 'file'), 'staged line')
  git('add', 'module/file')
  await writeFile(join(sub, 'file'), 'working line')
  const status = git('status', '--porcelain').toString()
  const summary = await changes()
  assert.match(summary, /MM file/)
  assert.doesNotMatch(summary, /outside/)
  assert.match(await changes({ view: 'staged' }), /\+staged line/)
  assert.match(await changes({ view: 'unstaged' }), /\+working line/)
  await assert.rejects(changes({ view: 'invalid' }), /Choose/)
  assert.equal(git('status', '--porcelain').toString(), status)
})

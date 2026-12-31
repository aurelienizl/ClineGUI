import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, mkdir, readdir, writeFile, readFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { installStarters } from '../src/desktop/starters.ts'
import { resolveServer } from '../src/desktop/servers.ts'
import { stageExtensions } from '../extensions/build.mjs'

const tools = ['d2', 'pdfcpu', 'typst', 'yq']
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
    assert.deepEqual(
      config.servers.map((s) => s.name),
      ['typst'],
    )
    const windows = platform === 'windows'
    const suffix = windows ? '.exe' : ''
    const { target } = config.servers[0]
    assert.equal(target, './bin/typst-mcp' + suffix)
    const files = ['skills/typst/assets/template.typ']
    for (const name of tools) {
      files.push('skills/' + name + '/SKILL.md', 'skills/' + name + '/' + name + suffix)
      assert.ok((await readFile(join(folder, 'licenses', name + '-LICENSE.txt'))).length)
    }
    assert.deepEqual(config.files, files.sort())
    for (const file of ['typst.txt', 'typst-NOTICE.txt', 'd2-THIRD_PARTY_NOTICES.txt'])
      assert.ok((await readFile(join(folder, 'licenses', file))).length)
    for (const file of [target, ...files.map((file) => 'instructions/' + file)]) {
      const bytes = await readFile(join(folder, file))
      if (file.endsWith('.md') || file.endsWith('.typ')) continue
      if (windows) {
        assert.equal(bytes.toString('ascii', 0, 2), 'MZ')
        assert.equal(bytes.readUInt16LE(bytes.readUInt32LE(60) + 4), 0x8664)
      } else {
        assert.equal(bytes.readUInt32BE(0), 0x7f454c46)
        assert.equal(bytes.readUInt16LE(18), 62)
      }
    }
    assert.ok(!(await readdir(folder, { recursive: true })).some((path) => path.endsWith('.go')))
  }
})

test('bundled defaults install with validated transports and reject links', async (t) => {
  const root = await workspace(t)
  const servers = await installStarters(bundle, root)
  const [server] = servers
  assert.deepEqual((await readdir(join(root, 'skills'))).sort(), tools)
  assert.ok(server.enabled && !server.workspace)
  const { transport } = resolveServer(server, undefined, new Map()).registration
  assert.equal(transport.type, 'stdio')
  assert.match(transport.command, /typst-mcp(\.exe)?$/)
  assert.equal(server.timeout, 45)
  assert.throws(
    () => resolveServer({ ...server, type: 'invalid' }, undefined, new Map()),
    /Unknown MCP transport/,
  )
  const path = join(root, 'skills', 'd2', 'SKILL.md')
  await writeFile(path, 'Custom instructions')
  await assert.rejects(installStarters(bundle, root), /EEXIST/)
  assert.equal(await readFile(path, 'utf8'), 'Custom instructions')
  await rm(join(root, 'skills'), { recursive: true })
  const outside = await workspace(t)
  await symlink(outside, join(root, 'skills'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(installStarters(bundle, root), /linked instructions/)
  await assert.rejects(readFile(join(outside, 'd2', 'SKILL.md')), /ENOENT/)
})

test('a different distribution can ship arbitrary instructions and standard MCP transports', async (t) => {
  const source = await workspace(t)
  const root = await workspace(t)
  const files = {
    'style/rule.md': 'rules/style.md',
    'check/workflow.md': 'workflows/check.md',
    'audit/SKILL.md': 'skills/audit/SKILL.md',
    'audit/assets/guide.txt': 'skills/audit/assets/guide.txt',
  }
  for (const [input, file] of Object.entries(files)) {
    const target = join(source, input)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, file)
  }
  const output = join(await workspace(t), 'defaults')
  const addServer = async (name, config) => {
    const dir = join(source, name, 'mcp')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'server.json'), JSON.stringify(config))
  }
  await addServer('metrics', { type: 'stdio', target: 'metrics', args: ['--local'], enabled: false })
  await stageExtensions(source, output, 'linux')
  const first = await installStarters(output, root)
  assert.equal(first[0].enabled, false)
  assert.deepEqual(first[0].args, ['--local'])
  for (const file of Object.values(files)) assert.equal(await readFile(join(root, file), 'utf8'), file)

  await stageExtensions(await workspace(t), output, 'linux')
  assert.deepEqual(await readdir(output), ['config.json'])
  assert.deepEqual(await installStarters(output, root), [])
})

test('a feature hook stages per-platform files and removal leaves no stale output', async (t) => {
  const source = await workspace(t)
  const output = join(await workspace(t), 'defaults')
  const dir = join(source, 'example')
  await mkdir(dir)
  await writeFile(join(dir, 'SKILL.md'), 'Example')
  await writeFile(join(dir, 'test.mjs'), 'throw Error("Never ship or run tests at build time")')
  await writeFile(
    join(dir, 'build.mjs'),
    `
    import { writeFile } from 'node:fs/promises'
    import { join } from 'node:path'
    export const build = ({skill, platform}) => writeFile(join(skill, 'target'), platform)
  `,
  )
  const config = await stageExtensions(source, output, 'windows')
  assert.deepEqual(config.files, ['skills/example/SKILL.md', 'skills/example/target'])
  assert.equal(await readFile(join(output, 'instructions/skills/example/target'), 'utf8'), 'windows')
  await rm(dir, { recursive: true })
  await stageExtensions(source, output, 'windows')
  assert.deepEqual(await readdir(output), ['config.json'])
})

test('packaging rejects invalid MCP settings before shipping a broken profile', async (t) => {
  const source = await workspace(t)
  const output = join(await workspace(t), 'defaults')
  const dir = join(source, 'example', 'mcp')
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

test('installed skill examples produce a checked report with no tools on PATH', async (t) => {
  const windows = process.platform === 'win32'
  const root = await workspace(t)
  const cwd = await workspace(t)
  await installStarters(join(temp, 'dist', windows ? 'windows' : 'linux'), root)
  // Start PowerShell with Windows' normal environment (including PATHEXT).
  // Clear PATH inside the shell and fail on launch errors as well as native errors.
  const shell = windows
    ? join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    : '/bin/sh'
  const env = windows ? { ...process.env, CLINE_DIR: root } : { PATH: '', CLINE_DIR: root }
  const run = (command) => {
    const script = "$ErrorActionPreference = 'Stop'; $env:Path = ''; " + command + '; exit $LASTEXITCODE'
    const args = windows
      ? [
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(script, 'utf16le').toString('base64'),
        ]
      : ['-c', command]
    return execFileSync(shell, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' })
  }
  const skills = {}
  const examples = {}
  for (const name of tools) {
    const text = await readFile(join(root, 'skills', name, 'SKILL.md'), 'utf8')
    skills[name] = text.replaceAll('\r\n', '\n')
    examples[name] = text.match(windows ? /PowerShell: `([^`]+)`/ : /Linux(?: shell)?: `([^`]+)`/)[1]
  }
  await writeFile(
    join(cwd, 'settings.yaml'),
    'equipment:\n  speed: 25\ndevices:\n  - {name: pump, active: true}\n  - {name: fan, active: false}\n',
  )
  const query = (args) => run(examples.yq.replace(`'.equipment.speed' "settings.yaml"`, args)).trim()
  const speed = run(examples.yq).trim()
  assert.equal(speed, '25')
  assert.equal(JSON.parse(query(`-o=json '.' "settings.yaml"`)).equipment.speed, 25)
  assert.equal(query(`'.devices[] | select(.active == true) | .name' "settings.yaml"`), 'pump')
  await writeFile(join(cwd, 'settings.xml'), '<pump><id>P1</id></pump>')
  assert.equal(JSON.parse(query(`-p=xml -o=json '.' "settings.xml"`)).pump.id, 'P1')

  await writeFile(join(cwd, 'system.d2'), skills.d2.split('```d2\n')[1].split('```')[0])
  run(examples.d2)
  assert.match(await readFile(join(cwd, 'system.svg'), 'utf8'), /<svg/)
  run(examples.d2.replace('system.svg', 'system.png'))
  await writeFile(
    join(cwd, 'report.typ'),
    '= Speed ' + speed + '\n#image("system.png", width: 100%)\n#pagebreak()\nAppendix',
  )
  run(examples.typst)
  const pdf = (args) => run(examples.pdfcpu.replace('info "report.pdf"', args))
  assert.match(run(examples.pdfcpu), /Page count:\s+2/)
  pdf('trim -p 1 "report.pdf" "first.pdf"')
  pdf('merge "combined.pdf" "report.pdf" "first.pdf"')
  pdf('validate "combined.pdf"')
  assert.match(pdf('info "combined.pdf"'), /Page count:\s+3/)
})

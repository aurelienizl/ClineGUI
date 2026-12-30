import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { stageExtensions } from '../build.mjs'
import { installStarters } from '../../src/desktop/starters.ts'

const windows = process.platform === 'win32'
const runtimeEnv = windows ? { SystemRoot: process.env.SystemRoot, PATH: '' } : { PATH: '' }
const bundle = await mkdtemp(join(tmpdir(), 'typst-bundle-'))
after(() => rm(bundle, { recursive: true, force: true }))
await stageExtensions(join(import.meta.dirname, '..'), bundle, windows ? 'windows' : 'linux')

test('installed skill compiles offline without starting MCP', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'équipe test-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const root = join(cwd, 'user profile')
  await installStarters(bundle, root)
  const env = { ...runtimeEnv, CLINE_DIR: root }
  const compile = () =>
    execFileSync(
      windows
        ? join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
        : '/bin/sh',
      windows
        ? [
            '-NoProfile',
            '-Command',
            '& "$env:CLINE_DIR\\skills\\typst\\typst.exe" compile --ignore-system-fonts --root . report.typ report.pdf; exit $LASTEXITCODE',
          ]
        : [
            '-c',
            '"$CLINE_DIR/skills/typst/typst" compile --ignore-system-fonts --root . report.typ report.pdf',
          ],
      { cwd, env, stdio: 'pipe' },
    )
  const source = join(cwd, 'report.typ')
  await writeFile(source, '#unknownfunction()')
  assert.throws(compile, /unknown variable/)
  const template = await readFile(join(root, 'skills/typst/assets/template.typ'), 'utf8')
  await writeFile(join(cwd, 'équipe.typ'), 'Local appendix')
  await writeFile(source, template + '\n#include "équipe.typ"')
  compile()
  assert.equal((await readFile(join(cwd, 'report.pdf'))).subarray(0, 5).toString(), '%PDF-')
})

test('Typst MCP only serves local documentation', () => {
  function request(method, name, args) {
    const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { name, arguments: args } })
    const binary = join(bundle, 'bin', windows ? 'typst-mcp.exe' : 'typst-mcp')
    return JSON.parse(execFileSync(binary, { input, env: runtimeEnv })).result
  }
  const { tools } = request('tools/list')
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['search', 'read'],
  )
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint))
  const result = request('tools/call', 'search', { query: 'table.header' })
  const id = result.content[0].text.split(' ')[0]
  assert.equal(id, 'model/table#definitions-header')
  assert.match(request('tools/call', 'read', { id }).content[0].text, /repeat.*bool/)
  assert.equal(request('tools/call', 'read', { id: '../../report.typ' }).isError, true)
})

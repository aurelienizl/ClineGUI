import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir, readFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { resolveServer } from '../src/desktop/servers.ts'

const draft = {
  id: '123',
  name: 'docs',
  type: 'streamableHttp',
  target: 'https://example.test/mcp',
  args: [],
  cwd: '',
  values: [{ name: 'Authorization', value: 'private' }],
  enabled: true,
}
test('MCP secrets stay out of public preferences and are bound to their destination', () => {
  const secrets = new Map()
  const { server } = resolveServer(draft, undefined, secrets, (k, v) => secrets.set(k, v))
  assert.doesNotMatch(JSON.stringify(server), /private/)
  assert.equal(
    resolveServer(server, server, secrets).registration.transport.headers.authorization,
    'private',
  )
  assert.throws(
    () => resolveServer({ ...server, target: 'https://other.test' }, server, secrets),
    /Re-enter/,
  )
  assert.throws(
    () =>
      resolveServer(
        { ...draft, values: [...draft.values, { name: 'authorization', value: 'other' }] },
        server,
        secrets,
      ),
    /unique/,
  )
  assert.throws(
    () => resolveServer({ ...draft, target: 'https://name:password@example.test' }, server, secrets),
    /credentials/,
  )
  assert.throws(() => resolveServer({ ...draft, timeout: -1 }, server, secrets), /positive/)
})

test('changing the configured SSH destination requires a fresh password', () => {
  const secrets = new Map()
  const { server } = resolveServer(
    {
      ...draft,
      type: 'stdio',
      target: 'ssh-mcp',
      values: [
        { name: 'SSH_HOST', value: 'ops@staging' },
        { name: 'SSH_PASSWORD', value: 'dummy' },
      ],
    },
    undefined,
    secrets,
    (k, v) => secrets.set(k, v),
  )
  assert.equal(resolveServer(server, server, secrets).registration.transport.env.SSH_HOST, 'ops@staging')
  const changed = { ...server, values: [{ name: 'SSH_HOST', value: 'ops@new' }, server.values[1]] }
  assert.throws(() => resolveServer(changed, server, secrets), /Re-enter SSH_PASSWORD/)
})

test('SDK instruction discovery, slash expansion and managed files', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'instruction-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  process.env.CLINE_DIR = join(dir, 'global')
  process.env.HOME = dir
  const { instructions, commandContext, setEnabled } = await import('../src/runtime/instructions.ts')
  const folder = join(dir, 'workspace')
  await mkdir(folder)
  const run = (request) => instructions(folder, request)
  assert.equal(
    setEnabled('---\r\nname: test\r\n---\r\nHello', false),
    '---\r\ndisabled: true\r\nname: test\r\n---\r\nHello',
  )
  const external = join(folder, '.claude', 'commands')
  await mkdir(external, { recursive: true })
  const path = join(external, 'team-review.md')
  await writeFile(
    path,
    '---\ndescription: Check team changes\nallowed-tools: Read\nmodel: other\n---\nDelegate the review of $ARGUMENTS. !`echo hello`',
  )
  const teamCommand = (await run({ action: 'list' })).items.find((i) => i.path === path)
  assert.equal(teamCommand.managed, false)
  assert.equal(teamCommand.description, 'Check team changes')
  const full = await commandContext(folder, '/workflow team-review docs $&')
  assert.match(full, /Delegate the review of docs \$&\. !`echo hello`/)
  assert.doesNotMatch(full, /allowed-tools|model: other/)
  assert.equal(
    full,
    await commandContext(folder, 'continue', [{ role: 'user', content: '/team-review docs $&' }]),
  )
  await assert.rejects(run({ action: 'delete', path }), /imported/)
  await rm(path)
  for (const kind of ['workflow', 'skill', 'rule']) {
    const scope = kind === 'skill' ? 'global' : 'workspace'
    const name = 'my-' + kind
    const content = '---\ndescription: Check the project\n---\n\nRun the custom ' + kind
    const create = { action: 'create', kind, name, content, scope }
    const { items, path } = await run(create)
    const item = items.find((i) => i.path === path)
    assert.equal(item?.name, name, JSON.stringify(items))
    assert.equal(item.scope, scope)
    assert.equal(item.managed, true)
    await assert.rejects(run(create), /EEXIST/)
    if (kind !== 'rule') {
      assert.equal(item.command, name)
      const expanded = await commandContext(folder, '/' + name + ' argument')
      assert.match(expanded, /Run the custom/)
      assert.equal(expanded, await commandContext(folder, '/' + kind + ' ' + name))
      assert.equal(
        expanded,
        await commandContext(folder, 'continue', [{ role: 'user', content: '/' + kind + ' ' + name }]),
      )
    }
    const off = await run({ action: 'toggle', path, enabled: false, before: content })
    assert.equal(off.items.find((i) => i.path === path)?.enabled, false)
    assert.equal(await commandContext(folder, '/' + name), '')
    await assert.rejects(run({ action: 'delete', path, before: content }), /changed/)
    const saved = await run({
      action: 'save',
      path,
      before: off.content,
      content: 'Updated instructions',
    })
    assert.equal(saved.items.find((i) => i.path === path)?.enabled, true)
    const moved = await run({
      action: 'save',
      scope: scope === 'global' ? 'workspace' : 'global',
      path,
      before: saved.content,
      content: saved.content,
    })
    assert.notEqual(moved.path, path)
    assert.equal(await readFile(moved.path, 'utf8'), saved.content)
    await run({ action: 'delete', path: moved.path, before: saved.content })
    await assert.rejects(readFile(path), /ENOENT/)
  }
  const create = {
    action: 'create',
    kind: 'skill',
    scope: 'workspace',
    content: 'Hello',
    name: '../oops',
  }
  await assert.rejects(run(create), /file name/)
  await symlink(dir, join(folder, '.cline', 'skills', 'linked'), 'dir')
  await assert.rejects(run({ ...create, name: 'linked' }), /linked/)
  const imported = join(folder, 'AGENTS.md')
  await writeFile(imported, 'Do stuff.')
  const { items } = await run({ action: 'list' })
  assert.equal(items.find((i) => i.path === imported)?.managed, false)
  await assert.rejects(run({ action: 'delete', path: imported, before: 'Do stuff.' }), /imported/)
})

test('stdio MCP inspection and tool visibility in Plan and Act', async () => {
  const { inspectServer, createTurnServers } = await import('../src/runtime/servers.ts')
  const script = `
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
   const {id,method,params}=JSON.parse(line)
   if(id==null)return
   const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'example',version:'1'}}:
   {tools:['lookup','write'].map(name=>({name,inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:name==='lookup'}}))}
   console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
 })`
  const server = {
    name: 'test',
    transport: { type: 'stdio', command: process.execPath, args: ['-e', script] },
    timeoutSeconds: 4,
  }
  assert.deepEqual(
    (await inspectServer(server)).map((t) => t.readOnly),
    [true, false],
  )
  for (const mode of ['plan', 'act']) {
    const session = createTurnServers()
    try {
      const policies = {}
      const tools = await session.tools(
        { servers: [server], mode, approval: 'ask' },
        policies,
        assert.fail,
      )
      assert.equal(tools.length, mode === 'plan' ? 1 : 2)
      assert.match(tools[0].name, /lookup/)
      assert.equal(policies[tools[0].name].autoApprove, false)
    } finally {
      await session.dispose()
    }
  }
})

test('slow MCP initialization times out and leaves the turn available', { timeout: 8000 }, async () => {
  const { createTurnServers } = await import('../src/runtime/servers.ts')
  const session = createTurnServers()
  const slow = {
    name: 'slow-server',
    timeoutSeconds: 1,
    transport: { type: 'stdio', command: process.execPath, args: ['-e', 'setInterval(() => {}, 5000)'] },
  }
  const errors = []
  try {
    const tools = await session.tools({ servers: [slow], mode: 'act', approval: 'ask' }, {}, (text) =>
      errors.push(text),
    )
    assert.deepEqual(tools, [])
    assert.equal(errors.length, 1)
    assert.match(errors[0], /slow-server/)
  } finally {
    await session.dispose()
  }
})

test('SSE uses the configured headers on the event stream and message requests', async (t) => {
  const { inspectServer } = await import('../src/runtime/servers.ts')
  let stream
  const headers = []
  const endpoint = createServer(async (req, res) => {
    headers.push(req.headers['x-fixture'])
    if (req.method === 'GET') {
      stream = res
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('event: endpoint\ndata: /messages\n\n')
      return
    }
    let body = ''
    for await (const data of req) body += data
    const { id, method, params } = JSON.parse(body)
    res.writeHead(202)
    res.end()
    if (id == null) return
    const result =
      method === 'initialize'
        ? {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'example', version: '1' },
          }
        : { tools: [] }
    stream.write('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n\n')
  })
  t.after(() => {
    endpoint.close()
    endpoint.closeAllConnections()
  })
  endpoint.listen(0, '127.0.0.1')
  await once(endpoint, 'listening')
  const url = 'http://127.0.0.1:' + endpoint.address().port + '/events'
  const tools = await inspectServer({
    name: 'fixture',
    transport: { type: 'sse', url, headers: { 'x-fixture': 'ok' } },
    timeoutSeconds: 4,
  })
  assert.deepEqual(tools, [])
  assert.ok(headers.length >= 3 && headers.every((value) => value === 'ok'))
})

test('workspace MCP overrides are isolated, including a disabled override', async () => {
  const { activeServers, visibleServers } = await import('../src/shared/servers.ts')
  const project = { ...draft, workspace: '/project', id: 'local' }
  const other = { ...draft, workspace: '/other', id: 'external' }
  assert.deepEqual(activeServers([project, draft, other], '/project'), [project])
  assert.deepEqual(activeServers([draft, project, other], '/other'), [other])
  assert.deepEqual(visibleServers([draft, project, other], ''), [draft])
  assert.deepEqual(activeServers([draft, { ...project, enabled: false }], '/project'), [])
})
test('command prefixes distinguish commands, paths and parameters', async () => {
  const { commandPrefix, suggestions } = await import('../src/shared/commands.ts')
  const skill = { kind: 'skill', command: 'audit', enabled: true }
  const flow = { kind: 'workflow', command: 'publish', enabled: true }
  const entries = [flow, skill, { ...skill, enabled: false }]
  assert.deepEqual(suggestions(entries, '/skill au'), [skill])
  assert.deepEqual(suggestions(entries, '/workflow'), [flow])
  assert.deepEqual(suggestions(entries, '/aud'), [skill])
  assert.deepEqual(suggestions(entries, '/etc/project'), [])
  assert.equal(commandPrefix('/workflow publish with arguments').name, 'publish')
})

test('coding styles list dynamically and read only matching regular guides from each scope', async (t) => {
  const { codingStyleTool } = await import('../src/runtime/coding-style.ts')
  const root = await mkdtemp(join(tmpdir(), 'coding-styles-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'library')
  const folder = join(root, 'project')
  const styles = join('skills', 'code-conformity', 'styles')
  const local = join(folder, '.cline', styles)
  await mkdir(join(library, styles), { recursive: true })
  await mkdir(local, { recursive: true })
  await writeFile(join(library, styles, 'general.md'), 'General')
  await writeFile(join(library, styles, 'cpp.md'), 'Global C++')
  await writeFile(join(local, 'cpp.md'), 'Project C++')
  await writeFile(join(root, 'outside.md'), 'Private')
  await symlink(join(root, 'outside.md'), join(local, 'outside.md'))
  const tool = codingStyleTool(folder, library)
  const lookup = async (language) => (await tool.execute({ language })).output
  assert.deepEqual(await lookup(), { available: ['cpp', 'general'], guides: [], missing: [] })
  const cpp = await lookup('C++')
  assert.deepEqual(cpp.guides.map((g) => g.text).sort(), ['General', 'Global C++', 'Project C++'])
  assert.ok((await lookup('rust')).missing.length)
  await writeFile(join(local, 'rust.md'), 'Rust conventions')
  assert.deepEqual(
    (await lookup('rust')).guides.map((g) => g.file),
    ['general.md', 'rust.md'],
  )
  assert.doesNotMatch(JSON.stringify(await lookup('../../outside')), /Private/)
  await rm(local, { recursive: true })
  await symlink(root, local, 'dir')
  assert.doesNotMatch(JSON.stringify(await lookup('outside')), /Private/)
})

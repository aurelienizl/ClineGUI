import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDefaultMcpServerClientFactory } from '@cline/sdk'
import { SessionServers, createTurnServers } from '../src/runtime/servers.ts'
import { stageExtensions } from '../extensions/build.mjs'
import { installStarters } from '../src/desktop/starters.ts'
import { resolveServer } from '../src/desktop/servers.ts'

test('standalone MCP server validates inputs and executes bounded SSH commands', async (t) => {
  const bin = await mkdtemp(join(tmpdir(), 'ssh-test-'))
  let server, client, passwordClient
  const cache = new SessionServers()
  t.after(async () => {
    // Release every process before removing its executable and cwd on Windows.
    await cache.close()
    await client?.disconnect()
    await passwordClient?.disconnect()
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close')
      server.kill()
      await closed
    }
    await rm(bin, { recursive: true, force: true, maxRetries: 5 })
  })
  const windows = process.platform === 'win32'
  const bundle = join(bin, 'extension defaults')
  const fixture = join(bin, windows ? 'fixture.exe' : 'fixture')
  await mkdir(join(bin, '.ssh'))
  await stageExtensions('extensions', bundle, windows ? 'windows' : 'linux')
  const { servers } = await installStarters(bundle, join(bin, 'profile'), [])
  const ssh = servers.find((server) => server.name === 'ssh')
  const { registration } = resolveServer(ssh, undefined, new Map())
  execFileSync('go', ['build', '-o', fixture, './mcp/ssh/testdata/server.go'], { cwd: 'extensions' })
  server = spawn(fixture, { cwd: bin, stdio: ['ignore', 'pipe', 'inherit'] })
  const [data] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const port = Number(data)
  const config = join(bin, '.ssh', 'config')
  if (windows) {
    // Runner temp directories can inherit read access for other users.
    execFileSync('icacls', [
      join(bin, '.ssh', 'identity'),
      '/inheritance:r',
      '/grant:r',
      process.env.USERNAME + ':R',
    ])
  }
  const path = (filename) => join(bin, '.ssh', filename).replaceAll('\\', '/')
  await writeFile(
    config,
    `Host staging changed agent socket
  HostName 127.0.0.1
  Port ${port}
  User ops
Host changed
  UserKnownHostsFile "${path('changed')}"
Host staging changed 127.0.0.1
  IdentityFile "${path('identity')}"
  IdentityAgent none
Host agent socket
  IdentityFile "${path('identity.pub')}"
Host socket
  IdentityAgent "${join(bin, 'agent.sock')}"
Host gateway
  HostName private.invalid
  HostKeyAlias private-key
  Port 2222
  User ops
  ProxyJump staging
  IdentityFile "${path('identity')}"
Host *
  IdentitiesOnly yes
  UserKnownHostsFile "${path('known_hosts')}"
  GlobalKnownHostsFile none
`,
  )
  const env = { SSH_CONFIG: config, SSH_AUTH_SOCK: join(bin, 'agent.sock') }
  client = await createDefaultMcpServerClientFactory()({
    ...registration,
    transport: { ...registration.transport, env, args: [windows ? '-timeout=4s' : '-timeout=2s'] },
  })
  await client.connect()
  const tools = await client.listTools()
  assert.deepEqual(
    tools.map((t) => t.name),
    ['ssh_exec', 'ssh_files', 'ssh_job_start', 'ssh_job'],
  )
  assert.equal(tools[0].annotations.readOnlyHint, false)
  async function call(args, name = 'ssh_exec') {
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) throw Error(result.content[0].text)
    return result.content[0].text
  }
  const valid = { host: 'ops@web-1', command: 'hostname' }
  for (const host of ['', '-Ffile', 'user@-host', 'host -o X', 'a;b', 'user@host\n'])
    await assert.rejects(call({ ...valid, host }), /alias/)
  for (const port of [0, -1, 1.1, 65536, '22']) await assert.rejects(call({ ...valid, port }), /port/)
  for (const command of ['', ' ', 'id\0'])
    await assert.rejects(call({ ...valid, command }), /remote command/)
  await assert.rejects(call({ ...valid, password: 'secret' }), /only host/)
  await assert.rejects(call({ ...valid, credential: { value: 'unsupported' } }), /only host/)
  await assert.rejects(call({ host: 'fixture@127.0.0.1', port }), /Permission denied/i)
  const host = 'staging'
  const check = await call({ host })
  assert.match(check, /hostname && whoami/)
  assert.match(check, /Host staging/)
  const command = 'echo "$(hostname)" | head -1'
  assert.ok((await call({ host: 'ops@127.0.0.1', port, command })).endsWith(command))
  if (!windows) {
    assert.ok((await call({ host: 'agent', command })).endsWith(command))
    assert.ok((await call({ host: 'socket', command })).endsWith(command))
  }
  await assert.rejects(call({ host: 'changed' }), /host key verification failed/i)
  if (!windows) assert.ok((await call({ host: 'gateway', command })).endsWith(command))
  await assert.rejects(call({ host: 'other@staging' }), /permission denied/i)
  const keyClient = await createDefaultMcpServerClientFactory()({
    ...registration,
    transport: {
      ...registration.transport,
      env: {
        ...env,
        SSH_HOST: 'ops@127.0.0.1',
        SSH_PORT: String(port),
        SSH_IDENTITY_FILE: path('identity'),
      },
    },
  })
  try {
    await keyClient.connect()
    const result = await keyClient.callTool({ name: 'ssh_exec', arguments: {} })
    assert.ok(!result.isError, result.content[0].text)
    assert.match(result.content[0].text, /hostname && whoami/)
  } finally {
    await keyClient.disconnect()
  }
  const password = 'local-only-441'
  passwordClient = await createDefaultMcpServerClientFactory()({
    ...registration,
    transport: {
      ...registration.transport,
      env: {
        ...env,
        SSH_HOST: '127.0.0.1',
        SSH_PORT: String(port),
        SSH_USER: 'fixture',
        SSH_PASSWORD: password,
      },
    },
  })
  await passwordClient.connect()
  const descriptor = (await passwordClient.listTools()).find((t) => t.name === 'ssh_exec')
  assert.ok(!descriptor.inputSchema.required.includes('host'))
  assert.deepEqual(Object.keys(descriptor.inputSchema.properties).sort(), ['command', 'shell'])
  assert.ok(!JSON.stringify(descriptor).includes(password))
  const fixed = async (args) => passwordClient.callTool({ name: 'ssh_exec', arguments: args })
  const authenticated = await fixed({ command })
  assert.ok(!authenticated.isError, authenticated.content[0].text)
  assert.ok(authenticated.content[0].text.endsWith(command))
  for (const args of [
    { host: 'staging' },
    { host: 'ops@127.0.0.1' },
    { port: port + 1 },
    { password: 'bad' },
  ]) {
    const blocked = await fixed(args)
    assert.ok(blocked.isError)
    assert.ok(!JSON.stringify(blocked).includes(password))
  }
  await assert.rejects(call({ host, command: 'fail' }), /Exit 17.*diagnostic.*partial/s)
  const large = await call({ host, command: 'large' })
  assert.match(large, /x{15000}/)
  const identity = () => call({ host, command: 'identity' })
  assert.notEqual(await identity(), await identity())
  const shell = () => call({ host, command: "echo 'abc'", shell: 'ops' })
  assert.match(await shell(), /New shell.*line 1/s)
  assert.match(await shell(), /line 2/)
  const files = (action, options = {}) =>
    call({ host, path: '/sample', action, ...options }, 'ssh_files')
  await files('write', { content: 'hello', revision: 'new' })
  const read = await files('read')
  const revision = read.match(/revision ([0-9a-f]{64})/)[1]
  assert.match(await files('list', { path: '/' }), /sample/)
  assert.match(await files('read', { offset: 1, length: 3 }), /ell$/)
  await files('write', { revision, content: 'changed' })
  await assert.rejects(files('write', { revision, content: 'lost' }), /changed/)
  await assert.rejects(files('write', { revision: 'new', content: 'lost' }))
  assert.match(await files('read'), /changed$/)
  const localPath = join(bin, 'copy')
  await files('download', { localPath })
  await assert.rejects(files('download', { localPath }))
  assert.equal(await readFile(localPath, 'utf8'), 'changed')
  await files('upload', { path: '/another', localPath })
  assert.match(await files('read', { path: '/another' }), /changed$/)
  // The loopback server echoes ordinary commands verbatim.
  const unicode = 'x'.repeat(8191) + '😀done'
  const startedUnicode = await call({ host, command: unicode }, 'ssh_job_start')
  const unicodeId = startedUnicode.match(/Job (\S+) started/)[1]
  const readJob = (offset) => call({ id: unicodeId, action: 'read', offset }, 'ssh_job')
  let first = await readJob(0)
  for (let n = 0; n < 80 && !first.includes('exit 0'); n++) {
    await new Promise((resolve) => setTimeout(resolve, 25))
    first = await readJob(0)
  }
  assert.match(first, /exit 0 · next offset 8191 of 8199/)
  assert.ok((await readJob(8191)).endsWith('😀done'))
  assert.ok((await readJob(8192)).endsWith('😀done'))
  const start = await call({ host, command: 'wait' }, 'ssh_job_start')
  const id = start.match(/Job (\S+) started/)[1]
  const job = (action, offset = 0) => call({ id, action, offset }, 'ssh_job')
  await identity()
  for (let n = 0; n < 40 && !/started/.test(await job('read')); n++)
    await new Promise((r) => setTimeout(r, 25))
  assert.match(await job('read', 3), /rted$/)
  assert.match(await job('cancel'), /cancellation|cancelled/)
  assert.match(await shell(), /line 3/)
  await assert.rejects(call({ host, command: 'excess' }), /1 MiB/)
  await assert.rejects(call({ host, command: 'wait' }), /timed out/)

  // Two independent Cline turns retain a named shell. Another conversation starts fresh.
  async function turn(task) {
    const args = { host, shell: 'build', command: 'identity' }
    const session = createTurnServers(cache, task)
    try {
      const servers = [{ ...registration, transport: { ...registration.transport, env } }]
      const tools = await session.tools({ servers, mode: 'act', approval: 'ask' }, {}, assert.fail)
      const exec = tools.find((tool) => tool.name.endsWith('__ssh_exec'))
      return JSON.stringify(await exec.execute(args, { agentId: 'test', iteration: 1 }))
    } finally {
      await session.dispose()
    }
  }
  assert.match(await turn('task-a'), /line 1/)
  assert.match(await turn('task-a'), /line 2/)
  assert.match(await turn('task-b'), /line 1/)
  await cache.close('task-a')
  assert.match(await turn('task-a'), /line 1/)
})

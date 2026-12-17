import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDefaultMcpServerClientFactory } from '@cline/sdk'
import { stageExtensions } from '../extensions/build.mjs'
import { installStarters } from '../src/desktop/starters.ts'
import { resolveServer } from '../src/desktop/servers.ts'

test('standalone MCP server validates inputs and executes bounded SSH commands', async (t) => {
  const bin = await mkdtemp(join(tmpdir(), 'ssh test-'))
  let server, client
  t.after(async () => {
    await client?.disconnect()
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close')
      server.kill()
      await closed
    }
    await rm(bin, { recursive: true, force: true, maxRetries: 5 })
  })
  const windows = process.platform === 'win32'
  const bundle = join(bin, 'defaults')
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
  await writeFile(
    join(bin, '.ssh', 'config'),
    `Host staging changed agent socket
  HostName 127.0.0.1
  Port ${port}
  User ops
  IdentitiesOnly yes
Host staging changed 127.0.0.1
  IdentityFile ~/.ssh/identity
  IdentityAgent none
Host agent socket
  IdentityFile ~/.ssh/identity.pub
Host socket
  IdentityAgent ~/agent.sock
Host changed
  UserKnownHostsFile ~/.ssh/changed
Host multi
  ProxyJump staging,gateway
Host wrong-key
  ProxyJump changed
Host gateway multi wrong-key
  HostName private.invalid
  HostKeyAlias private-key
  Port 2222
  User ops
  ProxyJump ops@staging:${port}
  IdentityFile ~/.ssh/%r-%n-%p
  IdentityAgent none
Host cycle
  ProxyJump cycle
  User ops
Host external
  ProxyCommand unsupported
`,
  )
  for (const host of ['gateway', 'multi', 'wrong-key']) {
    await copyFile(join(bin, '.ssh', 'identity'), join(bin, '.ssh', 'ops-' + host + '-2222'))
  }
  const env = { PATH: '', HOME: bin, USERPROFILE: bin, SSH_AUTH_SOCK: join(bin, 'agent.sock') }
  client = await createDefaultMcpServerClientFactory()({
    ...registration,
    transport: { ...registration.transport, env, args: ['-timeout=1s'] },
  })
  await client.connect()
  const tools = await client.listTools()
  assert.deepEqual(
    tools.map((t) => t.name),
    ['ssh_exec'],
  )
  assert.equal(tools[0].annotations.readOnlyHint, false)
  async function call(args) {
    const result = await client.callTool({ name: 'ssh_exec', arguments: args })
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
  await assert.rejects(call({ host: 'changed' }), /host key changed/)
  assert.ok((await call({ host: 'gateway', command })).endsWith(command))
  assert.ok((await call({ host: 'multi', command })).endsWith(command))
  await assert.rejects(call({ host: 'wrong-key' }), /host key changed/)
  await assert.rejects(call({ host: 'cycle' }), /cycle/)
  await assert.rejects(call({ host: 'external' }), /ProxyCommand/)
  await assert.rejects(call({ host: 'ops@unknown.invalid' }), /Unknown SSH host/)
  await assert.rejects(call({ host: 'other@staging' }), /handshake failed/)
  await assert.rejects(call({ host, port: 22 }), /Unknown SSH host/)
  await assert.rejects(call({ host, command: 'fail' }), /Exit 17.*diagnostic.*partial/s)
  const large = await call({ host, command: 'large' })
  assert.ok(large.length < 12100 && large.endsWith('[Output truncated]'))
  await assert.rejects(call({ host, command: 'excess' }), /1 MiB/)
  await assert.rejects(call({ host, command: 'wait' }), /timed out/)
})

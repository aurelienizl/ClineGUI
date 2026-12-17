import { createDefaultMcpServerClientFactory, createMcpTools, InMemoryMcpManager } from '@cline/sdk'
import { loginTools, withPasswordReference, sshArguments } from './ssh.ts'
import { redact } from '../shared/errors.ts'
import type { McpTool } from '../shared/customization'
import type { RuntimeServer, RuntimeTurn } from '../shared/runtime'

export function serverValues(server: RuntimeServer) {
  const { transport } = server
  return Object.values((transport.type === 'stdio' ? transport.env : transport.headers) ?? {})
}

async function connect(server: RuntimeServer) {
  const client = new InMemoryMcpManager({
    clientFactory: createDefaultMcpServerClientFactory({
      clientName: 'ClineGUI',
      restrictConfiguredHeadersToOrigin: true,
    }),
  })
  try {
    await client.registerServer(server)
    return { provider: client, dispose: () => client.dispose() }
  } catch (error) {
    await client.dispose()
    throw error
  }
}

function failure(server: RuntimeServer, error: unknown) {
  return redact(
    server.name + ' · ' + (error instanceof Error ? error.message : String(error)),
    serverValues(server),
  )
}

export async function inspectServer(server: RuntimeServer): Promise<McpTool[]> {
  let connection
  try {
    connection = await connect(server)
    const tools = await connection.provider.listTools(server.name)
    return tools.map(({ name, description, annotations }) => ({
      name,
      description,
      readOnly: annotations?.readOnlyHint === true,
    }))
  } catch (error) {
    throw Error(failure(server, error))
  } finally {
    await connection?.dispose()
  }
}

type Connection = Awaited<ReturnType<typeof connect>>

// Only stdio processes that actually executed a tool need to survive a turn.
// Keep them isolated by conversation and exact registration, including credentials.
export class SessionServers {
  private idle = new Map<
    string,
    { task: string; name: string; connection: Connection; timer: NodeJS.Timeout }
  >()

  async close(task?: string, name?: string) {
    const work = []
    for (const [key, entry] of this.idle) {
      if ((task && task !== entry.task) || (name && entry.name !== name)) continue
      clearTimeout(entry.timer)
      this.idle.delete(key)
      work.push(entry.connection.dispose())
    }
    await Promise.allSettled(work)
  }

  async lease(task: string, server: RuntimeServer) {
    const key = JSON.stringify([task, server])
    const cached = this.idle.get(key)
    if (cached) {
      clearTimeout(cached.timer)
      this.idle.delete(key)
    }
    const connection = cached?.connection ?? (await connect(server))
    let used = !!cached
    let valid = false
    return {
      provider: connection.provider,
      ready() {
        valid = true
      },
      use() {
        used = true
      },
      release: async () => {
        if (!valid || !used || server.transport.type !== 'stdio') return connection.dispose()
        const timer = setTimeout(() => void this.close(task, server.name), 3600000).unref()
        this.idle.set(key, { connection, timer, task, name: server.name })
      },
    }
  }
}

export function createTurnServers(cache?: SessionServers, task?: string) {
  const close: (() => Promise<void>)[] = []
  const credentialTools = new Set<string>()
  return {
    credentialTools,
    async tools(
      { servers, mode, approval, sshSecrets }: RuntimeTurn,
      policies: Record<string, { enabled: boolean; autoApprove: boolean }>,
      report: (message: string) => void,
    ) {
      const groups = await Promise.all(
        servers.map(async (server, index) => {
          try {
            const lease = cache && task ? await cache.lease(task, server) : undefined
            const provider = lease?.provider ?? (await connect(server)).provider
            close.push(lease?.release ?? (() => provider.dispose()))
            const descriptors = await provider.listTools(server.name)
            lease?.ready()
            const visible = descriptors.filter(
              (tool) => mode === 'act' || tool.annotations?.readOnlyHint === true,
            )
            const isLogin = (name: string) => index === sshSecrets?.server && loginTools.includes(name)
            const tools = await createMcpTools({
              serverName: server.name,
              provider: {
                listTools: async () =>
                  visible.map((tool) => (isLogin(tool.name) ? withPasswordReference(tool) : tool)),
                callTool: (request) => {
                  lease?.use()
                  if (sshSecrets && isLogin(request.toolName)) {
                    return provider.callTool({
                      ...request,
                      arguments: sshArguments(request.arguments ?? {}, sshSecrets.values),
                    })
                  }
                  return provider.callTool(request)
                },
              },
              retryable: false,
              timeoutMs: server.timeoutSeconds ? server.timeoutSeconds * 1000 : undefined,
            })
            for (const tool of tools) {
              if (
                index === sshSecrets?.server &&
                loginTools.some((name) => tool.name.endsWith('__' + name))
              )
                credentialTools.add(tool.name)
              policies[tool.name] = { enabled: true, autoApprove: approval === 'all' }
            }
            return tools
          } catch (error) {
            report(failure(server, error))
            return []
          }
        }),
      )
      return groups.flat()
    },
    dispose: async () => {
      await Promise.all(close.map((dispose) => dispose()))
    },
  }
}

import { createDefaultMcpServerClientFactory, createMcpTools, InMemoryMcpManager } from '@cline/sdk'
import { redact } from '../shared/errors.ts'
import type { McpTool } from '../shared/customization'
import { connectBuiltin } from './builtins.ts'
import type { RuntimeServer, RuntimeTurn } from '../shared/runtime'

export function serverValues(server: RuntimeServer) {
  if ('builtin' in server) return []
  const { transport } = server
  return Object.values((transport.type === 'stdio' ? transport.env : transport.headers) ?? {})
}

async function connect(server: RuntimeServer, folder: string) {
  if ('builtin' in server) return connectBuiltin(server.builtin, folder)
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
    connection = await connect(server, '')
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

// Connect only for this turn. Expose each tool to Cline with the same approval
// choices as local tools. An offline integration shouldn't block other servers.
export function createTurnServers() {
  const close: (() => Promise<void>)[] = []
  return {
    async tools(
      { servers, mode, approval, folder }: RuntimeTurn,
      policies: Record<string, { enabled: boolean; autoApprove: boolean }>,
      report: (message: string) => void,
    ) {
      const groups = await Promise.all(
        servers.map(async (server) => {
          try {
            const { provider, dispose } = await connect(server, folder)
            close.push(dispose)
            const descriptors = await provider.listTools(server.name)
            const visible = descriptors.filter(
              (tool) => mode === 'act' || tool.annotations?.readOnlyHint === true,
            )
            const tools = await createMcpTools({
              serverName: server.name,
              provider: {
                listTools: async () => visible,
                callTool: (request) => provider.callTool(request),
              },
              retryable: false,
              timeoutMs: server.timeoutSeconds ? server.timeoutSeconds * 1000 : undefined,
            })
            for (const tool of tools)
              policies[tool.name] = { enabled: true, autoApprove: approval === 'all' }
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

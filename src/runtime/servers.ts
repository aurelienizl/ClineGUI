import {
  createDefaultMcpServerClientFactory,
  createMcpTools,
  InMemoryMcpManager,
  type McpServerRegistration,
} from '@cline/sdk'
import { redact } from '../shared/errors.ts'
import type { McpTool } from '../shared/customization'
import type { RuntimeTurn } from '../shared/runtime'

export function serverValues({ transport }: McpServerRegistration) {
  return Object.values((transport.type === 'stdio' ? transport.env : transport.headers) ?? {})
}

function manager() {
  return new InMemoryMcpManager({
    clientFactory: createDefaultMcpServerClientFactory({
      clientName: 'ClineGUI',
      restrictConfiguredHeadersToOrigin: true,
    }),
  })
}

function failure(server: McpServerRegistration, error: unknown) {
  return redact(
    server.name + ' · ' + (error instanceof Error ? error.message : String(error)),
    serverValues(server),
  )
}

export async function inspectServer(server: McpServerRegistration): Promise<McpTool[]> {
  const client = manager()
  try {
    await client.registerServer(server)
    const tools = await client.listTools(server.name)
    return tools.map(({ name, description, annotations }) => ({
      name,
      description,
      readOnly: annotations?.readOnlyHint === true,
    }))
  } catch (error) {
    throw Error(failure(server, error))
  } finally {
    await client.dispose()
  }
}

// Connect only for this turn. Expose each tool to Cline with the same approval
// choices as local tools. An offline integration shouldn't block other servers.
export function createTurnServers() {
  const client = manager()
  return {
    async tools(
      { servers, mode, approval }: RuntimeTurn,
      policies: Record<string, { enabled: boolean; autoApprove: boolean }>,
      report: (message: string) => void,
    ) {
      const groups = await Promise.all(
        servers.map(async (server) => {
          try {
            await client.registerServer(server)
            const descriptors = await client.listTools(server.name)
            const visible = descriptors.filter(
              (tool) => mode === 'act' || tool.annotations?.readOnlyHint === true,
            )
            const tools = await createMcpTools({
              serverName: server.name,
              provider: {
                listTools: async () => visible,
                callTool: (request) => client.callTool(request),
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
    dispose: () => client.dispose(),
  }
}

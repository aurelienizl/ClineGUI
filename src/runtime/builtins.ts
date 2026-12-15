import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { execFile } from 'node:child_process'
import { opendir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Builtin } from '../shared/servers'
import type { McpToolProvider } from '@cline/sdk'

const descriptors: Record<Builtin, Tool> = {
  'project-map': {
    name: 'project_map',
    description:
      'List top-level project paths and common build, test and package markers one level below. Skips generated directories. No file contents.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  'git-changes': {
    name: 'git_changes',
    description:
      'Inspect Git status or a staged or unstaged patch for the current folder. Untracked files only appear in status. Large output is truncated.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['status', 'staged', 'unstaged'], default: 'status' },
      },
      additionalProperties: false,
    },
  },
}

const skip = new Set([
  '.git',
  '.hg',
  '.svn',
  '.venv',
  '.cache',
  '__pycache__',
  'node_modules',
  'target',
  'dist',
  'build',
  'coverage',
  'vendor',
])
const marker =
  /^(?:readme(?:\..*)?|tests?|specs?|src|package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|CMakeLists\.txt|Makefile|Dockerfile|.+\.(?:sln|csproj))$/i

async function projectMap(folder: string) {
  const paths: string[] = []
  let directories = 0
  for await (const entry of await opendir(folder)) {
    if (skip.has(entry.name) || entry.isSymbolicLink()) continue
    if (paths.length === 150) {
      paths.push('[More root entries omitted]')
      break
    }
    if (!entry.isDirectory()) {
      if (entry.isFile()) paths.push(entry.name)
      continue
    }
    const markers: string[] = []
    if (++directories <= 40) {
      try {
        let scanned = 0
        for await (const child of await opendir(join(folder, entry.name))) {
          if (++scanned > 200) break
          if (marker.test(child.name)) markers.push(child.name + (child.isDirectory() ? '/' : ''))
        }
      } catch {
        markers.push('[unreadable]')
      }
    }
    paths.push(entry.name + '/' + (markers.length ? '  ' + markers.sort().join(', ') : ''))
  }
  return paths.sort().join('\n') || 'No project entries found.'
}

const execute = promisify(execFile)
async function gitChanges(folder: string, view: unknown) {
  if (view !== 'staged' && view !== 'unstaged' && view !== 'status')
    throw Error('Choose status, staged or unstaged.')
  const args =
    view === 'status'
      ? ['status', '--short', '--branch', '--untracked-files=normal']
      : [
          'diff',
          '--no-ext-diff',
          '--no-textconv',
          '--no-color',
          '--relative',
          ...(view === 'staged' ? ['--cached'] : []),
        ]
  try {
    const { stdout } = await execute(
      'git',
      ['--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', ...args, '--', '.'],
      { cwd: folder, timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 },
    )
    return stdout || 'No changes in this view.'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') throw Error('Git is unavailable. Check Git on PATH and the workspace folder.')
    if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
      throw Error('Patch exceeds 1 MiB. Use status and inspect individual files.')
    throw Error('Git could not read this folder. Check the repository and local Git permissions.')
  }
}

// A linked MCP pair keeps discovery and calls local to this turn, with no
// listening port, child server runtime or additional installation.
export async function connectBuiltin(kind: Builtin, folder: string) {
  const tool = descriptors[kind]
  const server = new Server({ name: kind, version: '1' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [{ ...tool, annotations: { readOnlyHint: true, openWorldHint: false } }],
  }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      if (params.name !== tool.name || !folder) throw Error('Select a workspace and a valid tool.')
      const result =
        kind === 'project-map'
          ? await projectMap(folder)
          : await gitChanges(folder, params.arguments?.view ?? 'status')
      const text = result.length > 12000 ? result.slice(0, 12000) + '\n[Output truncated]' : result
      return { content: [{ type: 'text', text }] }
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
      }
    }
  })
  const client = new Client({ name: 'ClineGUI', version: '1' })
  const [local, remote] = InMemoryTransport.createLinkedPair()
  const dispose = async () => {
    await Promise.all([client.close(), server.close()])
  }
  try {
    await server.connect(remote)
    await client.connect(local)
    const provider: McpToolProvider = {
      listTools: async () => (await client.listTools()).tools,
      async callTool({ toolName, arguments: args }) {
        const response = await client.callTool({ name: toolName, arguments: args })
        const block = Array.isArray(response.content) && response.content[0]
        if (block?.type !== 'text') throw Error('Empty built-in MCP response.')
        if (response.isError) throw Error(block.text)
        return block.text
      },
    }
    return { provider, dispose }
  } catch (error) {
    await dispose()
    throw error
  }
}

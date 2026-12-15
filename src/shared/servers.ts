import type { Server } from './customization'

// Scope is stored with user preferences. Opening a repository never imports
// executable commands or secret values from its files.
export function visibleServers(servers: Server[], folder: string) {
  return servers.filter((s) => !s.workspace || s.workspace === folder)
}

export function activeServers(servers: Server[], folder: string) {
  const selected = new Map<string, Server>()
  for (const server of visibleServers(servers, folder)) {
    const name = server.name.toLowerCase()
    if (server.workspace || !selected.has(name)) selected.set(name, server)
  }
  // An explicitly disabled workspace override also masks the global server.
  return [...selected.values()].filter((s) => s.enabled)
}

export const builtins = {
  'project-map': 'Find build files, test folders and modules in the current workspace.',
  'git-changes':
    'Review status and staged or unstaged patches in the current workspace. Requires Git on PATH.',
}
export type Builtin = keyof typeof builtins

export function isBuiltin(value: string): value is Builtin {
  return Object.hasOwn(builtins, value)
}

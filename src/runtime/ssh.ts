import type { Secret } from '../shared/task'

export const loginTools = ['ssh_exec', 'ssh_files', 'ssh_job_start']

export function withPasswordReference<T extends { inputSchema: Record<string, unknown> }>(tool: T) {
  const schema = tool.inputSchema
  const password = {
    type: 'string',
    description:
      'Optional {{SECRET_NAME}} reference from variables_read for this exact user@host and port. Never provide plaintext.',
  }
  return {
    ...tool,
    inputSchema: { ...schema, properties: { ...(schema.properties as object), password } },
  }
}

export function sshCredential(args: Record<string, unknown>, secrets: Secret[]) {
  const keys = Object.keys(args)
  if (
    keys.some(
      (k) => k.toLowerCase() === 'credential' || (k.toLowerCase() === 'password' && k !== 'password'),
    )
  )
    throw Error('Use the password field with a named secret reference.')
  if (!Object.hasOwn(args, 'password')) return
  const name =
    typeof args.password === 'string' && /^\{\{([A-Z_][A-Z_0-9]*)\}\}$/.exec(args.password)?.[1]
  const secret = secrets.find((s) => s.name === name)
  if (!name || !secret) throw Error('Use a saved {{SECRET_NAME}} in password. Check Task memory.')
  if (!secret.ssh || secret.ssh.host !== args.host || secret.ssh.port !== args.port)
    throw Error('Secret does not match this SSH user, host and port.')
  return secret
}

// Translate only the approved reference into the private stdio field. Never mutate the SDK input.
export function sshArguments(args: Record<string, unknown>, secrets: Secret[]) {
  const match = sshCredential(args, secrets)
  if (!match) return args
  const { password: _, ...rest } = args
  return { ...rest, credential: { ...match.ssh, value: match.value } }
}

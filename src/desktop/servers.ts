import { validateHeaderName, validateHeaderValue } from 'node:http'
import { isAbsolute } from 'node:path'
import { isBuiltin } from '../shared/servers.ts'
import type { RuntimeServer } from '../shared/runtime'
import type { Server } from '../shared/customization'

export const slot = (id: string, name: string) => 'mcp:' + id + ':' + name

export function resolveServer(
  draft: Server,
  previous: Server | undefined,
  secrets: ReadonlyMap<string, string>,
  remember?: (key: string, value: string) => void,
) {
  const { id, type, timeout } = draft
  const name = draft.name.trim(),
    target = draft.target.trim()
  const local = type === 'stdio'
  const args = local ? draft.args : []
  const cwd = local ? draft.cwd.trim() : ''
  if (!/^[a-z0-9-]+$/i.test(id) || !/^[a-zA-Z0-9_-]+$/.test(name))
    throw Error('Use letters, numbers, underscores or hyphens for the server name.')
  if (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 2147483))
    throw Error('Use a positive whole number of seconds for the MCP timeout.')
  if (type === 'builtin') {
    if (!isBuiltin(target) || draft.values.length) throw Error('Choose a built-in server.')
    const server: Server = {
      id,
      name,
      type,
      target,
      timeout,
      workspace: draft.workspace || undefined,
      enabled: !!draft.enabled,
      args: [],
      cwd: '',
      values: [],
    }
    return {
      server,
      registration: { name, builtin: target, timeoutSeconds: timeout } satisfies RuntimeServer,
    }
  }
  if (local) {
    if (!target || [target, cwd, ...args].some((v) => typeof v !== 'string' || v.includes('\0')))
      throw Error('Provide a valid executable and arguments.')
    if (cwd && !isAbsolute(cwd)) throw Error('Use an absolute working directory.')
  } else {
    if (type !== 'streamableHttp' && type !== 'sse') throw Error('Unknown MCP transport.')
    const url = URL.parse(target)
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.hash)
      throw Error('Enter an HTTP(S) server URL without embedded credentials or a fragment.')
  }
  const unchanged =
    previous?.type === type &&
    previous.target === target &&
    previous.cwd === cwd &&
    JSON.stringify(previous.args) === JSON.stringify(args)
  const entries = new Map<string, string>()
  const values = draft.values.map((row) => {
    const key = local ? row.name.trim() : row.name.trim().toLowerCase()
    if (!key || entries.has(key) || key.includes('=') || key.includes('\0'))
      throw Error('Provide a unique name for every value.')
    const storageKey = slot(id, key)
    let value = row.value
    if (value === undefined && row.saved) {
      if (!unchanged) throw Error('Re-enter saved values when changing the endpoint or command.')
      value = secrets.get(storageKey)
    }
    if (!value || value.includes('\0')) throw Error('Re-enter the missing value for ' + key + '.')
    if (!local) {
      try {
        validateHeaderName(key)
        validateHeaderValue(key, value)
      } catch {
        throw Error('Invalid MCP header name or value.')
      }
    }
    entries.set(key, value)
    remember?.(storageKey, value)
    return { name: key, saved: true }
  })
  const server: Server = {
    id,
    workspace: draft.workspace || undefined,
    name,
    enabled: !!draft.enabled,
    type,
    target,
    args,
    cwd,
    timeout,
    values,
  }
  const fields = Object.fromEntries(entries)
  const registration: RuntimeServer = {
    name,
    timeoutSeconds: timeout,
    transport: local
      ? { type, command: target, args, cwd: cwd || undefined, env: fields }
      : { type, url: target, headers: fields },
  }
  return { server, registration }
}

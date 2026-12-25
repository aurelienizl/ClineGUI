import { validateHeaderName, validateHeaderValue } from 'node:http'
import { connectionIssue } from '../shared/errors.ts'
import { isOpenAI } from '../shared/profiles.ts'
import { isTransient, retryAfter } from '../shared/retry.ts'
import type { Connection } from '../shared/api'

export const headerId = (id: string, name: string) => id + ':' + name.toLowerCase()

// Only the main process reads saved credentials. A draft with a saved flag
// and no replacement keeps the old value only at the original endpoint.
export function resolveCredentials(
  profile: Connection,
  savedUrl: string | undefined,
  secrets: ReadonlyMap<string, string>,
  keyDraft?: string,
) {
  const { id, url } = profile
  const endpoint = URL.parse(url)
  if (
    !endpoint ||
    !/^https?:$/.test(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  )
    throw Error('Use an HTTP(S) base URL without credentials or a fragment.')
  function saved(slot: string) {
    const value = secrets.get(slot)
    if (value && savedUrl !== url) throw Error('Re-enter or clear saved credentials for the new URL.')
    return value
  }
  const headers = new Map<string, string>()
  for (const row of profile.headers) {
    const name = row.name.trim().toLowerCase()
    if (!name && !row.value && !row.saved) continue
    if (headers.has(name)) throw Error('Each header name must be unique.')
    const value = row.value ?? (row.saved ? saved(headerId(id, name)) : undefined)
    if (!name || !value) throw Error('Enter both a name and a value for each custom header.')
    try {
      validateHeaderName(name)
      validateHeaderValue(name, value)
    } catch {
      throw Error('Invalid HTTP header name or value.')
    }
    headers.set(name, value)
  }
  const key = (keyDraft ?? saved(id) ?? '').trim()
  if (isOpenAI(endpoint)) {
    if (endpoint.protocol !== 'https:') throw Error('Use HTTPS for the OpenAI API.')
    if (!key && !headers.get('authorization')?.trim())
      throw Error('Enter your OpenAI API key in Settings.')
  }
  return { key, headers: Object.fromEntries(headers) }
}
let discovery: AbortController | undefined
export async function discoverModels(
  url: string,
  { key, headers }: ReturnType<typeof resolveCredentials>,
  request = fetch,
) {
  discovery?.abort()
  const controller = (discovery = new AbortController())
  const endpoint = new URL(url)
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/models'
  const requestHeaders =
    key && !headers.authorization ? { ...headers, authorization: 'Bearer ' + key } : headers
  let response: Response
  try {
    response = await request(endpoint, {
      headers: requestHeaders,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      redirect: 'error',
    })
  } catch (error) {
    if (controller.signal.aborted) throw error
    const issue = connectionIssue(error)
    if (issue) throw Error(issue)
    return { error: 'Could not connect to the model server' }
  }
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 407)
      throw Error('Proxy authentication required (HTTP 407). Check your system sign-in.')
    const error = 'HTTP ' + response.status
    if (isTransient(response.status)) return { error, delay: retryAfter(response.headers) }
    throw Error(error)
  }
  let json: { data?: { id: unknown }[] } | null
  try {
    json = await response.json()
  } catch (error) {
    if (controller.signal.aborted) throw error
    // A JSON parse error can include the server's response body.
    if (error instanceof SyntaxError) throw Error('Expected an OpenAI model list.')
    return { error: 'Could not finish loading the model list' }
  }
  if (!Array.isArray(json?.data)) throw Error('Expected an OpenAI model list.')
  return [
    ...new Set(
      json.data.map((m) => m?.id).filter((id): id is string => typeof id === 'string' && !!id.trim()),
    ),
  ].sort()
}

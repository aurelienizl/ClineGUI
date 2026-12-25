import { containsCredential, credentialWarning as warning } from '../shared/credentials.ts'
import type { RuntimeTurn } from '../shared/runtime'
import { redact } from '../shared/errors.ts'
import { safetyPrompt } from './prompt.ts'

// Fast guard for explicit file reads. This is not a shell or filesystem sandbox.
export function privatePath(path: string) {
  return path
    .split(/[\\/]/)
    .some(
      (part) =>
        /^(?:\.env(?:\..*)?|\.ssh|\.gnupg|\.aws|\.netrc|\.npmrc|\.git-credentials|id_(?:rsa|ed25519|ecdsa|dsa)|.+\.(?:p12|pfx|key|pem))$/i.test(
          part,
        ) && !/^\.env\.(?:sample|example|template)$/i.test(part),
    )
}

// Protect both OpenAI request formats at the last boundary, including
// resumed history, tool results and summaries. Leave the transport auth intact.
export function modelGuard(turn: RuntimeTurn, send = fetch) {
  const values = [
    turn.key,
    ...Object.values(turn.headers),
    ...turn.servers.flatMap(({ transport }) =>
      transport.type === 'stdio'
        ? Object.entries(transport.env ?? {})
            .filter(([name]) => /pass(word|phrase)?|secret|token|key|auth/i.test(name))
            .map(([, value]) => value)
        : Object.values(transport.headers ?? {}),
    ),
  ]
  const credentials = values
    .filter(Boolean)
    .flatMap((value) => [value, value.replace(/^Bearer\s+/i, '')])
  // Tiny values such as a tenant number or a local test key can occur
  // throughout source text. Avoid replacing them inside unrelated words.
  const unique = [...new Set(credentials)].filter(Boolean)
  const long = unique.filter((v) => v.length >= 6)
  const short = unique.filter((v) => v.length < 6)
  const literals = unique.map((v) => JSON.stringify(v).slice(1, -1))
  const mask = (text: string) => {
    if (containsCredential(text) || short.includes(text.trim())) return warning
    const safe = redact(text, long)
    return safe === text ? text : safe + '\n' + warning
  }
  const guarded: typeof fetch = (input, init) => {
    // Match discovery. A redirect could forward the prompt and custom headers elsewhere.
    init = { ...init, redirect: 'error' }
    // The SDK requires a key even for gateways authenticated by a custom header.
    // Keep its placeholder local so chat and GET /models use the same credentials.
    if (!turn.key && !turn.headers.authorization) {
      const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined))
      headers.delete('authorization')
      init.headers = headers
    }
    if (typeof init.body !== 'string') return send(input, init)
    const raw = init.body
    const native = turn.profile?.provider === 'openai-native'
    if (!native && !containsCredential(raw) && !literals.some((value) => raw.includes(value)))
      return send(input, init)
    const body = JSON.parse(raw)
    if (native) body.store = false
    if (typeof body.instructions === 'string') body.instructions = mask(body.instructions)
    if (typeof body.input === 'string') body.input = mask(body.input)
    const items = Array.isArray(body.input) ? body.input : (body.messages ?? [])
    for (const message of items) {
      if (typeof message.output === 'string') message.output = mask(message.output)
      if (Array.isArray(message.output))
        for (const part of message.output) if (typeof part.text === 'string') part.text = mask(part.text)
      if (typeof message.arguments === 'string' && mask(message.arguments) !== message.arguments)
        message.arguments = JSON.stringify({ warning })
      if (typeof message.content === 'string') {
        message.content = mask(message.content)
        if (message.role === 'system' && message.content === warning)
          message.content = safetyPrompt('chat') + '\n' + warning
      } else if (Array.isArray(message.content))
        for (const part of message.content)
          if (typeof part.text === 'string') part.text = mask(part.text)
      if (typeof message.reasoning_content === 'string')
        message.reasoning_content = mask(message.reasoning_content)
      for (const call of message.tool_calls ?? []) {
        const args = call.function?.arguments
        if (typeof args === 'string' && mask(args) !== args)
          call.function.arguments = JSON.stringify({ warning })
      }
    }
    return send(input, { ...init, body: JSON.stringify(body) })
  }
  return { send: guarded, mask }
}

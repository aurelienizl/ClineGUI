import type { ChatError } from './api'

export function requestFailure(text: string, resumable = true): ChatError {
  return {
    role: 'error',
    state: 'failed',
    label: 'Request failed',
    text,
    hint: resumable ? 'Type “continue” to resume when ready.' : 'Send your prompt again when ready.',
  }
}

// Mask longer values first when a key is also part of a custom header.
export function redact(text: string, values: Iterable<string>) {
  for (const secret of [...values].filter(Boolean).sort((a, b) => b.length - a.length))
    text = text.replaceAll(secret, '[redacted]')
  return text
}

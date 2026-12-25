import type { ChatError } from './api'

export function requestFailure(text: string, resumable = true): ChatError {
  return {
    role: 'error',
    state: 'failed',
    label: 'Request failed',
    text,
    retry: resumable ? 'continue' : 'resend',
  }
}

// Mask longer values first when a key is also part of a custom header.
export function redact(text: string, values: Iterable<string>) {
  for (const secret of [...values].filter(Boolean).sort((a, b) => b.length - a.length))
    text = text.replaceAll(secret, '[redacted]')
  return text
}

// Keep network diagnostics useful without copying a URL, response body or credentials.
export function connectionIssue(error: unknown) {
  if (!(error instanceof Error)) return
  const message = error.message
  if (/^net::ERR_(PROXY_AUTH|INVALID_AUTH_CREDENTIALS)/.test(message))
    return 'Proxy authentication failed. Check your system sign-in.'
  if (/^net::ERR_(PROXY_|TUNNEL_|NO_SUPPORTED_PROXIES|MANDATORY_PROXY_|PAC_)/.test(message))
    return 'Could not connect through the proxy. Check the system proxy or PAC configuration.'
  if (/^net::ERR_(CERT_|SSL_)/.test(message))
    return 'TLS verification failed. Check the server name and your organization’s trusted certificates.'
  if (message.startsWith('net::ERR_NAME_NOT_RESOLVED'))
    return 'Could not resolve the model server. Check the host, VPN and proxy settings.'
  if (/^Attempted to redirect|^net::ERR_.*REDIRECT/.test(message))
    return 'The server redirected the request. Enter the final API base URL.'
}

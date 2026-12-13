// Match the request policy of the gateway bundled with @cline/sdk 0.2.2.
export const maxRetries = 3
export const isTransient = (status: number) => [408, 409, 429].includes(status) || status >= 500

export function retryAfter(headers: Headers) {
  const ms = headers.get('retry-after-ms')
  const value = headers.get('retry-after')
  let delay = Number(ms)
  if (!ms && value) {
    delay = Number(value) * 1000
    if (Number.isNaN(delay)) delay = Date.parse(value) - Date.now()
  }
  return delay > 0 && delay < 60000 ? delay : undefined
}

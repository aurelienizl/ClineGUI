import { net } from 'electron'

// Use Chromium's system proxy, PAC and trust settings in both main and utility processes.
export const modelFetch: typeof fetch = async (input, init) => {
  try {
    return await net.fetch(input instanceof URL ? input.href : input, { ...init, redirect: 'error' })
  } catch (error) {
    // Match the fetch errors that the SDK recognizes for transport retries.
    if (
      error instanceof Error &&
      /^net::ERR_(EMPTY_RESPONSE|CONNECTION_|NETWORK_|TIMED_OUT)/.test(error.message)
    )
      throw new TypeError('fetch failed', { cause: error })
    throw error
  }
}

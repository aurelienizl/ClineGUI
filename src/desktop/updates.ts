const repo = 'aurelienizl/ClineGUI'
const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function updates(
  version: string,
  request: (url: string, init: RequestInit) => Promise<Response>,
  open: (url: string) => Promise<void>,
) {
  let latest = ''
  let last: Promise<string> | undefined
  async function check() {
    const response = await request(`https://api.github.com/repos/${repo}/releases/latest`, {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    })
    if (!response.ok) throw Error('GitHub unavailable')
    const { tag_name: tag, prerelease, draft } = await response.json()
    if (typeof tag !== 'string' || !stable.test(tag) || prerelease || draft)
      throw Error('Invalid stable release')
    const [current, prereleaseId] = version.split('-')
    const order = tag.slice(1).localeCompare(current!, 'en', { numeric: true })
    latest = order > 0 || (order === 0 && prereleaseId) ? tag : ''
    return latest
  }
  return {
    // Renderer reloads reuse the previous check, including offline failures.
    checkUpdate(manual: boolean) {
      if (!last || manual) last = check()
      return last
    },
    async openUpdate() {
      if (latest) await open(`https://github.com/${repo}/releases/tag/${latest}`)
    },
  }
}

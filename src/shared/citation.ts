export type LineRange = { start: number; end: number }
export type Citation = { path: string; range?: LineRange }

export const imageFile = /\.(png|jpe?g|gif|webp|bmp)$/i
export const pdfFile = /\.pdf$/i

// Interpret Markdown destinations as relative paths, never as browser URLs.
// Decode once, after separating the optional line fragment, so %23 is a filename character.
export function parseCitation(href: string): Citation | undefined {
  if (typeof href !== 'string' || !href || href.includes('?')) return
  const hash = href.indexOf('#')
  let path: string
  try {
    path = decodeURIComponent(hash < 0 ? href : href.slice(0, hash)).replaceAll('\\', '/')
  } catch {
    return
  }
  if (!path || path.startsWith('/') || /[:\x00-\x1f\x7f]/.test(path)) return
  const parts = path.split('/')
  if (parts.some((part) => part === '..' || (part !== '.' && /[. ]$/.test(part)))) return
  if (hash < 0) return { path }
  const lines = /^#L([1-9]\d*)(?:-L?([1-9]\d*))?$/i.exec(href.slice(hash))
  if (!lines) return
  const start = Number(lines[1])
  const end = Number(lines[2] ?? start)
  if (!Number.isSafeInteger(end) || end < start) return
  return { path, range: { start, end } }
}

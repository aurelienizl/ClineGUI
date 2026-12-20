function headingTitle(line: string) {
  return /^ {0,3}#{1,6}[ \t]+(.+)/
    .exec(line)?.[1]
    ?.replace(/[ \t]+#+[ \t]*$/, '')
    .trim()
}

export function sectionTitle(value: unknown) {
  if (value == null) return undefined
  if (typeof value !== 'string' || /[\r\n]/.test(value.trim()))
    throw Error('Use a single section title.')
  const title = value.trim()
  if (!title) return undefined
  if (!title.startsWith('#')) return title
  const heading = headingTitle(title)
  if (!heading) throw Error('Use a section title such as "Current state".')
  return heading
}

// Index ATX headings by source offset. Fenced examples must never become edit targets.
export function headings(markdown: string) {
  const result: { title: string; start: number; body: number }[] = []
  let fence = ''
  for (const match of markdown.matchAll(/^(.*)(?:\r?\n|$)/gm)) {
    const line = match[1]!
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().split(fence[0]!).join('')) fence = ''
      continue
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (marker) {
      fence = marker[1]!
      continue
    }
    const title = headingTitle(line)
    if (title) result.push({ title, start: match.index, body: match.index + match[0].length })
  }
  return result
}

export function sectionRange(markdown: string, name: string) {
  const all = headings(markdown)
  const matches = all.filter((h) => h.title.toLowerCase() === name.toLowerCase())
  if (matches.length > 1) throw Error('Multiple headings match. Use a unique heading title.')
  const match = matches[0]
  if (!match) return
  return { ...match, end: all[all.indexOf(match) + 1]?.start ?? markdown.length }
}

// A named write must remain readable as a single section. Keep extra titles as labels.
function sectionBody(text: string, name: string) {
  const parts: string[] = []
  let offset = 0
  for (const heading of headings(text)) {
    const prefix = text.slice(offset, heading.start)
    parts.push(prefix)
    if (offset || prefix.trim() || heading.title.toLowerCase() !== name.toLowerCase())
      parts.push('**' + heading.title + '**\n')
    offset = heading.body
  }
  const body = (parts.join('') + text.slice(offset)).trim()
  if (offset && !body) throw Error('Include text below the section heading.')
  return body
}

export function writeSection(markdown: string, name: string | undefined, text: string, append: boolean) {
  if (typeof text !== 'string' || (!text.trim() && append)) throw Error('Provide Markdown text.')
  const nl = markdown.includes('\r\n') ? '\r\n' : '\n'
  const join = (...parts: string[]) => parts.filter(Boolean).join(nl + nl)
  if (name === undefined && append) return join(markdown, text)
  if (name === undefined) throw Error('Choose a notebook section.')
  const section = sectionRange(markdown, name)
  const body = sectionBody(text, name).replace(/\r?\n/g, nl)
  if (!section) return join(markdown.trimEnd(), '## ' + name + nl + body)
  const previous = markdown.slice(section.body, section.end).trimEnd()
  const next = append ? join(previous, body) : body
  const suffix = markdown.slice(section.end)
  return markdown.slice(0, section.body).trimEnd() + nl + next + (suffix ? nl + nl + suffix : '')
}

// Put working state first even when an older section contains pages of logs.
export function notebookPreview(markdown: string) {
  if (markdown.length <= 4000) return markdown
  const all = headings(markdown)
  const focus = [
    'current state',
    'decisions',
    'remaining work',
    'next steps',
    'objective',
    'confirmed findings',
    'findings',
  ]
  const entries = all.map((h, i) => ({
    title: h.title,
    priority: focus.indexOf(h.title.toLowerCase()),
    body: markdown.slice(h.body, all[i + 1]?.start).trim(),
  }))
  const selected = entries
    .filter((e) => e.priority >= 0)
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 5)
  const summary = selected.map((e) => '## ' + e.title + '\n' + e.body.slice(-480)).join('\n\n')
  const index = all
    .map((h) => h.title)
    .join(' · ')
    .slice(0, 400)
  const start = [summary || markdown.slice(0, 1700), index ? 'Sections: ' + index : '']
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 2900)
  return (
    start +
    '\n… (partial notebook, use notebook_read for missing sections) …\n' +
    markdown.slice(-(3900 - start.length))
  )
}

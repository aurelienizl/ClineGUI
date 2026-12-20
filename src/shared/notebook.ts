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
    const title = /^ {0,3}#{1,6}[ \t]+(.+)/
      .exec(line)?.[1]
      ?.replace(/[ \t]+#+[ \t]*$/, '')
      .trim()
    if (title) result.push({ title, start: match.index, body: match.index + match[0].length })
  }
  return result
}

export function sectionRange(markdown: string, name: string) {
  if (typeof name !== 'string' || !name.trim() || /[\r\n]/.test(name) || /^#/.test(name.trim()))
    throw Error('Use a single heading title without leading # marks.')
  const all = headings(markdown)
  const matches = all.filter((h) => h.title.toLowerCase() === name.trim().toLowerCase())
  if (matches.length > 1) throw Error('Multiple headings match. Use a unique heading title.')
  const match = matches[0]
  if (!match) return
  return { ...match, end: all[all.indexOf(match) + 1]?.start ?? markdown.length }
}

export function writeSection(markdown: string, name: string | undefined, text: string, append: boolean) {
  if (typeof text !== 'string' || (!text.trim() && append)) throw Error('Provide Markdown text.')
  const nl = markdown.includes('\r\n') ? '\r\n' : '\n'
  const join = (...parts: string[]) => parts.filter(Boolean).join(nl + nl)
  if (name === undefined && append) return join(markdown, text)
  if (name === undefined) throw Error('Choose a notebook section.')
  const section = sectionRange(markdown, name)
  if (headings(text).length) throw Error('Provide the body only. Use separate calls for other headings.')
  const body = text.trim().replace(/\r?\n/g, nl)
  if (!section) return join(markdown.trimEnd(), '## ' + name.trim() + nl + body)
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

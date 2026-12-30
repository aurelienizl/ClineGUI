// Maintainer-only snapshot of the versioned Typst site's HTML layout.
import { writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { version } from '../build.mjs'

async function fetchPage(route) {
  const response = await fetch('https://typst.app/docs/' + route)
  if (!response.ok) throw Error(route + ' HTTP ' + response.status)
  return response.text()
}

const index = await fetchPage('')
if (!index.includes('documentation applies to Typst ' + version)) throw Error('Typst version mismatch')
const links = index.matchAll(/href="\/docs\/((?:reference|guides|tutorial)\/[^"#]*)"/g)
const routes = new Set(Array.from(links, (match) => match[1]))
const docs = {}
for (const route of [...routes].sort()) {
  const page = route.slice(0, -1).replace(/^reference\//, '')
  const html = await fetchPage(route)
  const main = html.match(/<MAIN>(.*?)<\/MAIN>/s)?.[1]
  if (!main) throw Error('Missing documentation in ' + route)
  const text = main
    .replace(/<UL class="breadcrumbs".*?<\/UL>|<DIV class="tooltip-context">.*?<\/DIV><\/DIV>/gs, '')
    .replace(/<(button|svg|style|script|template)\b[^>]*>.*?<\/\1>/gis, '')
    .replace(
      /<H2 id="([^"]+)"|<H3 id="(parameters-[^"]+)"|<H3 id="([^"]+)" class="scoped-definition"/g,
      (tag, heading, parameter, definition) => '\f' + (heading || parameter || definition) + '\n' + tag,
    )
    .replace(/<\/?(?:P|LI|PRE|TR|H[1-5]|BR)\b(?:[^">]|"[^"]*")*>/g, '\n')
    .replaceAll('<DIV class="additional-info"><DIV>', '  ')
    .replace(/<(?:SMALL|TD|TH)\b[^>]*>|<DIV class="additional-info">/g, ' ')
    .replace(/<(?:[^">]|"[^"]*")*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
  for (const [i, section] of text.split('\f').entries()) {
    const split = i ? section.indexOf('\n') : -1
    const id = i ? page + '#' + section.slice(0, split) : page
    const body = section
      .slice(split + 1)
      .trim()
      .replace(/\n+/g, '\n')
    if (!body || ['Definitions', 'Functions', 'Parameters'].includes(body)) continue
    if (id in docs) throw Error('Duplicate section ' + id)
    docs[id] = body
  }
}
if (!docs['model/table#definitions-header'] || !docs.syntax) throw Error('Incomplete Typst reference')
await writeFile(new URL('docs.json.gz', import.meta.url), gzipSync(JSON.stringify(docs)))

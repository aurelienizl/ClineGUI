import DOMPurify from 'dompurify'
import { Marked } from 'marked'
import { createContext, mount, unmount } from 'svelte'
import { parseCitation } from '../shared/citation'
import FileLink from './FileLink.svelte'

export const [getCitationHandler, setCitationHandler] = createContext<(href: string) => void>()
const marked = new Marked({
  renderer: { html: ({ text }) => (/^<br\s*\/?>$/i.test(text) ? '<br>' : '') },
})

function render(text: string) {
  return DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }), {
    ALLOWED_TAGS: [
      'a',
      'p',
      'strong',
      'em',
      'ul',
      'ol',
      'li',
      'pre',
      'code',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'hr',
      'br',
      'blockquote',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'del',
    ],
    ALLOWED_ATTR: ['href'],
    RETURN_DOM_FRAGMENT: true,
  })
}

// Work on a detached fragment. No model-supplied href ever reaches the page.
export function markdownRenderer() {
  const open = getCitationHandler()
  return (node: HTMLElement, text: string) => {
    const links: ReturnType<typeof mount>[] = []
    function clear() {
      for (const link of links) void unmount(link)
      links.length = 0
    }
    function update(value: string) {
      clear()
      const fragment = render(value) ?? document.createDocumentFragment()
      for (const anchor of fragment.querySelectorAll('a')) {
        const href = anchor.getAttribute('href') ?? ''
        const citation = parseCitation(href)
        if (!citation) {
          anchor.replaceWith(...anchor.childNodes)
          continue
        }
        const target = document.createElement('span')
        anchor.replaceWith(target)
        links.push(
          mount(FileLink, {
            target,
            props: { label: anchor.textContent, citation, open: () => open(href) },
          }),
        )
      }
      node.replaceChildren(fragment)
    }
    update(text)
    return { update, destroy: clear }
  }
}

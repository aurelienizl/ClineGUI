import type { Instruction } from './customization'

// Accept both Cline's /name form and explicit /skill name or /workflow name.
export function commandPrefix(text: string) {
  const match = /^\/(?:(skill|workflow)(?:[ \t]+|$))?([^\s/]*)/i.exec(text)
  if (!match || text[match[0].length] === '/') return
  return { kind: match[1]?.toLowerCase(), name: match[2]?.toLowerCase() ?? '', length: match[0].length }
}

export function suggestions(items: Instruction[], text: string) {
  const prefix = commandPrefix(text)
  if (!prefix) return []
  return items.filter(
    (i) =>
      i.command &&
      i.enabled &&
      (!prefix.kind || i.kind === prefix.kind) &&
      (i.command.toLowerCase().includes(prefix.name) ||
        (!prefix.kind && i.kind.startsWith(prefix.name))),
  )
}

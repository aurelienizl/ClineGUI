import type { ClineCore } from '@cline/sdk'
import { commandPrefix } from '../shared/commands.ts'
import {
  createUserInstructionConfigService,
  parseRuleConfigFromMarkdown,
  parseSkillConfigFromMarkdown,
  parseWorkflowConfigFromMarkdown,
} from '@cline/sdk'
import { lstat, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { createWriteQueue } from '../shared/write-queue.ts'
import type {
  Instruction,
  InstructionAction,
  InstructionKind,
  Library,
  Scope,
} from '../shared/customization'

const kinds = ['rule', 'skill', 'workflow'] as const
const enqueue = createWriteQueue()

function root(scope: Scope, folder: string) {
  if (scope === 'global' && process.env.CLINE_DIR) return process.env.CLINE_DIR
  if (scope === 'workspace' && folder) return join(folder, '.cline')
  throw Error('Open a workspace first.')
}
function inside(base: string, path: string) {
  const child = relative(base, path)
  return !isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep)
}

async function withInstructions<T>(
  folder: string,
  read: (service: ReturnType<typeof createUserInstructionConfigService>) => T,
) {
  const options = { workspacePath: folder || undefined }
  const service = createUserInstructionConfigService({
    rules: options,
    skills: { ...options, includePluginSkills: false },
    workflows: options,
  })
  try {
    await service.start()
    return read(service)
  } finally {
    service.stop()
  }
}

type History = Awaited<ReturnType<ClineCore['readMessages']>>

// Rebuild the active instructions from the full transcript on every turn.
// SDK compaction can replace earlier model messages with a lossy summary.
export function commandContext(folder: string, prompt: string, history: History = []) {
  const references: string[] = []
  const skills = new Map<string, string>()
  for (const message of history) {
    const parts =
      typeof message.content === 'string'
        ? [{ type: 'text' as const, text: message.content }]
        : message.content
    for (const part of parts) {
      if (part.type === 'text' && message.role === 'user') {
        const text = part.text.replace(/^<user_input\b[^>]*>/, '').replace(/<\/user_input>$/, '')
        if (text.startsWith('/')) references.push(text)
      }
      if (part.type === 'tool_use' && part.name === 'skills' && typeof part.input.skill === 'string')
        skills.set(part.id, part.input.skill)
      if (part.type === 'tool_result' && !part.is_error && skills.has(part.tool_use_id))
        references.push('/skill ' + skills.get(part.tool_use_id))
    }
  }
  if (prompt.startsWith('/')) references.push(prompt)
  if (!references.length) return ''
  return withInstructions(folder, (service) => {
    const commands = service.listRuntimeCommands()
    const active = new Map<string, string>()
    for (const text of references) {
      const prefix = commandPrefix(text)
      if (!prefix) continue
      const command = commands.find(
        (c) => (!prefix.kind || prefix.kind === c.kind) && c.name.toLowerCase() === prefix.name,
      )
      if (!command) {
        if (text === prompt && prefix.kind)
          throw Error('Choose an enabled ' + prefix.kind + ' from Customize or the / menu.')
        continue
      }
      const { kind, name, instructions } = command
      active.set(
        kind === 'workflow' ? kind : name + ' skill',
        '## /' + kind + ' ' + name + '\n' + instructions,
      )
    }
    return active.size
      ? '\n\n# Loaded task instructions\nUse these instructions for the current task. Continue from completed steps. The commands are already loaded.\n' +
          [...active.values()].join('\n\n')
      : ''
  })
}

async function discover(folder: string) {
  return withInstructions(folder, (service) => {
    const commands = service.listRuntimeCommands()
    const items: Instruction[] = []
    for (const kind of kinds)
      for (const { filePath: path, item, id } of service.listRecords(kind)) {
        const scope =
          folder && inside(folder, path) && !inside(root('global', folder), path)
            ? 'workspace'
            : 'global'
        const managed = inside(join(root(scope, folder), kind + 's'), path)
        const command =
          kind === 'rule' || item.disabled
            ? undefined
            : commands.find((c) => c.kind === kind && c.id === id)?.name
        items.push({
          kind,
          path,
          scope,
          name: item.name,
          description: 'description' in item ? item.description : undefined,
          managed,
          enabled: !item.disabled,
          command,
        })
      }
    return items.sort((a, b) => a.name.localeCompare(b.name))
  })
}

// Keep the user's Markdown, line endings and unrelated front matter intact.
export function setEnabled(content: string, enabled: boolean) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const line = 'disabled: ' + String(!enabled)
  const header = /^---\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(content)
  if (!header || header.index !== 0) return ['---', line, '---', content].join(eol)
  const front = header[0]
  const field = /^disabled:[^\r\n]*/m
  return (
    (field.test(front) ? front.replace(field, line) : '---' + eol + line + front.slice(3)) +
    content.slice(front.length)
  )
}

function validate(kind: InstructionKind, content: string, path: string) {
  if (!content.trim() || content.includes('\0')) throw Error('Enter Markdown instructions.')
  const parse = {
    skill: parseSkillConfigFromMarkdown,
    workflow: parseWorkflowConfigFromMarkdown,
    rule: parseRuleConfigFromMarkdown,
  }[kind]
  const item = parse(content, kind === 'skill' ? basename(dirname(path)) : basename(path, '.md'))
  if (!item.instructions.trim()) throw Error('Enter instructions below the front matter.')
}

async function checkPath(base: string, path: string) {
  // Never follow a symlink outside the managed directories on a write.
  let current = base
  for (const part of ['', ...relative(base, path).split(sep)]) {
    current = join(current, part)
    const info = await lstat(current).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (info?.isSymbolicLink()) throw Error('Edit linked instructions in their source directory.')
  }
}

export function instructions(folder: string, request: InstructionAction): Promise<Library> {
  return enqueue(async () => {
    const items = await discover(folder)
    if (request.action === 'list') return { items }
    if (request.action === 'create') {
      const { kind, scope, content } = request
      const name = request.name.trim()
      if (!kinds.includes(kind) || !/^[a-zA-Z0-9_-]+$/.test(name))
        throw Error('Use letters, numbers, underscores or hyphens for the file name.')
      const base = root(scope, folder)
      const path = join(base, kind + 's', kind === 'skill' ? join(name, 'SKILL.md') : name + '.md')
      validate(kind, content, path)
      await checkPath(base, path)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, content, { flag: 'wx' })
      return { items: await discover(folder), path, content }
    }
    const { path } = request
    const item = items.find((i) => i.path === path)
    if (!item) throw Error('Instructions changed on disk. Refresh the list.')
    if (request.action === 'read') return { items, path, content: await readFile(path, 'utf8') }
    if (!item.managed) throw Error('Edit imported instructions in their source directory.')
    await checkPath(root(item.scope, folder), path)
    if ((await readFile(path, 'utf8')) !== request.before)
      throw Error('File changed on disk. Refresh before editing.')
    if (request.action === 'delete') {
      await unlink(path)
      return { items: await discover(folder) }
    }
    const content =
      request.action === 'toggle' ? setEnabled(request.before, request.enabled) : request.content
    validate(item.kind, content, path)
    if (request.action === 'save' && request.scope && request.scope !== item.scope) {
      const base = root(request.scope, folder)
      const destination = join(base, relative(root(item.scope, folder), path))
      await checkPath(base, destination)
      if (item.kind === 'skill' && (await readdir(dirname(path))).length > 1)
        throw Error('Move the entire skill folder in your file manager to include its supporting files.')
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, content, { flag: 'wx' })
      // An interrupted move may leave a copy. Never remove an externally edited source.
      if ((await readFile(path, 'utf8')) !== request.before)
        throw Error('Source changed during move. Both copies were kept.')
      await unlink(path)
      return { items: await discover(folder), path: destination, content }
    }
    await writeFile(path, content)
    return { items: await discover(folder), path, content }
  })
}

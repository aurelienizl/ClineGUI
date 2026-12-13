import {
  createUserInstructionConfigService,
  parseRuleConfigFromMarkdown,
  parseSkillConfigFromMarkdown,
  parseWorkflowConfigFromMarkdown,
} from '@cline/sdk'
import { lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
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

export function expandCommand(folder: string, prompt: string) {
  if (!prompt.startsWith('/')) return prompt
  return withInstructions(folder, (service) => service.resolveRuntimeSlashCommand(prompt))
}

async function discover(folder: string) {
  return withInstructions(folder, (service) => {
    const commands = service.listRuntimeCommands()
    const items: Instruction[] = []
    for (const kind of kinds)
      for (const { filePath: path, item, id } of service.listRecords(kind)) {
        const scope = folder && inside(folder, path) ? 'workspace' : 'global'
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
    await writeFile(path, content)
    return { items: await discover(folder), path, content }
  })
}

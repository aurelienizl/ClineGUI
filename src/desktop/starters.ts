import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { checkPath, LinkedInstruction } from '../shared/instruction-path.ts'
import { resolveServer } from './servers.ts'
import type { Server } from '../shared/customization'

type Defaults = {
  servers: (Pick<Server, 'name' | 'type' | 'target'> &
    Partial<Pick<Server, 'enabled' | 'args' | 'cwd' | 'timeout'>>)[]
  files: string[]
}

async function installInstruction(bundle: string, root: string, file: string) {
  if (!/^(rules|skills|workflows)\//.test(file) || file.split(/[\\/]/).includes('..'))
    throw Error('Invalid instruction path in defaults.')
  const path = join(root, file)
  try {
    await checkPath(root, path)
    await mkdir(dirname(path), { recursive: true })
    await copyFile(join(bundle, 'instructions', file), path, constants.COPYFILE_EXCL)
  } catch (error) {
    if (error instanceof LinkedInstruction) return
    if (
      !['EEXIST', 'ENOTDIR', 'EISDIR', 'EACCES', 'EPERM', 'EROFS'].includes(
        (error as NodeJS.ErrnoException).code ?? '',
      )
    )
      throw error
  }
}

export async function installStarters(
  bundle: string,
  root: string,
  existing: Server[],
  installed: string[] = [],
) {
  const config: Defaults = JSON.parse(await readFile(join(bundle, 'config.json'), 'utf8'))
  // Keep the names of deleted items so new bundles only add unseen defaults.
  const seen = new Set(installed)
  const servers = [...existing]
  for (const entry of config.servers) {
    const name = entry.name.toLowerCase()
    const key = 'mcp/' + name
    if (seen.has(key)) continue
    seen.add(key)
    if (servers.some((s) => !s.workspace && s.name.toLowerCase() === name)) continue

    const draft: Server = { enabled: true, args: [], cwd: '', ...entry, id: randomUUID(), values: [] }
    if (draft.type === 'stdio' && draft.target.startsWith('./')) {
      draft.target = join(bundle, draft.target)
      // Cline's Windows stdio launcher uses cmd.exe. Keep paths with spaces out of its command line.
      if (process.platform === 'win32') {
        draft.cwd = dirname(draft.target)
        draft.target = '.\\' + basename(draft.target)
      }
    }
    servers.push(resolveServer(draft, undefined, new Map()).server)
  }
  for (const file of config.files) {
    if (seen.has(file)) continue
    await installInstruction(bundle, root, file)
    seen.add(file)
  }
  if (seen.size !== installed.length) return { servers, installed: [...seen] }
}

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { checkPath } from '../shared/instruction-path.ts'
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
  await checkPath(root, path)
  await mkdir(dirname(path), { recursive: true })
  await copyFile(join(bundle, 'instructions', file), path, constants.COPYFILE_EXCL)
}

export async function installStarters(bundle: string, root: string) {
  const config: Defaults = JSON.parse(await readFile(join(bundle, 'config.json'), 'utf8'))
  const servers: Server[] = []
  for (const entry of config.servers) {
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
  for (const file of config.files) await installInstruction(bundle, root, file)
  return servers
}

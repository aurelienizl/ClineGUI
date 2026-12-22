import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, unlink } from 'node:fs/promises'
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

// A recorded install alone does not establish ownership. Preserve every edited
// copy, linked path and unrelated file, including supporting files in skill folders.
const retired: Record<string, string[]> = {
  'rules/engineering.md': [
    '058080db1d1996c1e28e29792e82416fc6a9d95a4921c638fdaa2c6ce014eed8',
    '5baefefaba3c14507cea58bc3733dd684b663b8145b0fb5a4e80341cc1b20d9b',
    'd714357adceab96332da16ac805c03757d3ed70207173472b7bc923274cd1b2b',
  ],
  'skills/disk-usage/SKILL.md': ['3008b742954074a1103bfd4d2738654a1b9da60b0c5a3dce4cfb50d946b31947'],
  'skills/host-pressure/SKILL.md': ['c7cb29ca2258f447c24cf23a4e568c8f89e715f79731816bb3ba3de7a3cd5733'],
  'skills/network-path/SKILL.md': ['f083b6a5817145ef1958e0d4b42b7452aab09f2137340f143ca843f0980173a7'],
  'skills/systemd-service/SKILL.md': [
    '05482bdcf8e924104d88dd4933f6859cea1cd91b2ea4a0c584b866f126ed87d5',
  ],
  'workflows/change-review.md': ['0a5372c40b66a4737d0db762b6b51ee9fdb4b53c20dec2ba8d5e35c3a70358c5'],
}

async function retireStarters(root: string, seen: Set<string>) {
  for (const [file, hashes] of Object.entries(retired)) {
    if (!seen.has(file)) continue
    const path = join(root, file)
    try {
      await checkPath(root, path)
      const content = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n')
      if (hashes.includes(createHash('sha256').update(content).digest('hex'))) await unlink(path)
    } catch (error) {
      if (error instanceof LinkedInstruction || (error as NodeJS.ErrnoException).code) continue
      throw error
    }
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
  const rule = 'rules/assistant.md'
  if (config.files.includes(rule) && !seen.has(rule)) await retireStarters(root, seen)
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

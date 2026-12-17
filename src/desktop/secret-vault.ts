import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { validateNotes, type Notes, type Secret } from '../shared/task.ts'
import type { RuntimeServer } from '../shared/runtime'

type Storage = { encryptString: (text: string) => Buffer; decryptString: (bytes: Buffer) => string }

export function bundledSSH(server: RuntimeServer, bin: string) {
  const t = server.transport
  if (t.type !== 'stdio' || Object.keys(t.env ?? {}).length || t.args?.length) return false
  return process.platform === 'win32'
    ? t.command === '.\\ssh-mcp.exe' && t.cwd === bin
    : t.command === join(bin, 'ssh-mcp')
}

// The encrypted payload includes the task, name and permitted destination.
export class SecretVault {
  private memory = new Map<string, { scope: string; text: string }>()
  private storage: Storage
  constructor(storage: Storage) {
    this.storage = storage
  }

  seal(scope: string, notes: Notes, previous: Notes, secure: boolean): Notes {
    validateNotes(notes)
    const secrets = notes.secrets.map(({ name, ssh, value }) => {
      if (!value) {
        const old = previous.secrets.find(
          (row) => row.name === name && row.ssh?.host === ssh?.host && row.ssh?.port === ssh?.port,
        )
        if (!old) throw Error('Provide a value for the new secret or changed destination.')
        return old
      }
      const text = JSON.stringify([scope, name, ssh?.host, ssh?.port, value])
      if (secure)
        return { name, ssh, value: 'os:' + this.storage.encryptString(text).toString('base64') }
      const token = 'ram:' + randomUUID()
      this.memory.set(token, { scope, text })
      return { name, ssh, value: token }
    })
    return { ...notes, secrets }
  }

  private open(scope: string, { name, ssh, value }: Secret, secure: boolean) {
    try {
      const text =
        secure && value.startsWith('os:')
          ? this.storage.decryptString(Buffer.from(value.slice(3), 'base64'))
          : this.memory.get(value)?.text
      if (!text) return
      const data = JSON.parse(text)
      // Previous SSH-only vault records predate user-defined secret names.
      if (data.length === 4 && ssh) data.splice(1, 0, name)
      const [saved, key, host, port, secret] = data
      if (
        saved === scope &&
        key === name &&
        host === (ssh?.host ?? null) &&
        port === (ssh?.port ?? null) &&
        typeof secret === 'string'
      )
        return secret
    } catch {
      /* Keep the token if the user's keyring is unavailable. */
    }
  }

  visible(scope: string, notes: Notes, secure: boolean): Notes {
    return {
      ...notes,
      secrets: notes.secrets.map((row) => ({
        name: row.name,
        ssh: row.ssh,
        value: '',
        saved: !!this.open(scope, row, secure),
      })),
    }
  }

  credentials(scope: string, notes: Notes, secure: boolean): Secret[] {
    return notes.secrets.flatMap((row) => {
      if (!row.ssh) return []
      const value = this.open(scope, row, secure)
      return value ? [{ name: row.name, ssh: row.ssh, value }] : []
    })
  }

  forget(scope: string, keep?: Notes) {
    for (const [token, entry] of this.memory)
      if (entry.scope === scope && !keep?.secrets.some((p) => p.value === token))
        this.memory.delete(token)
  }
}

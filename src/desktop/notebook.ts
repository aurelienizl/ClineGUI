import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { validateNotes, type Notes, type Password } from '../shared/task.ts'
import type { RuntimeServer } from '../shared/runtime'

type Storage = { encryptString: (text: string) => Buffer; decryptString: (bytes: Buffer) => string }

export function bundledSSH(server: RuntimeServer, bin: string) {
  const t = server.transport
  if (t.type !== 'stdio' || Object.keys(t.env ?? {}).length || t.args?.length) return false
  return process.platform === 'win32'
    ? t.command === '.\\ssh-mcp.exe' && t.cwd === bin
    : t.command === join(bin, 'ssh-mcp')
}

// Bind each sealed value to the conversation and exact SSH login. A copied
// token cannot be reassigned to another destination by editing notes.json.
export class NotebookVault {
  private memory = new Map<string, { scope: string; text: string }>()
  private storage: Storage
  constructor(storage: Storage) {
    this.storage = storage
  }

  seal(scope: string, notes: Notes, previous: Notes, secure: boolean): Notes {
    validateNotes(notes)
    const passwords = notes.passwords.map(({ host, port, value }) => {
      if (!value) {
        const old = previous.passwords.find((row) => row.host === host && row.port === port)
        if (!old) throw Error('Provide a password for the new SSH destination.')
        return old
      }
      const text = JSON.stringify([scope, host, port, value])
      if (secure)
        return { host, port, value: 'os:' + this.storage.encryptString(text).toString('base64') }
      const token = 'ram:' + randomUUID()
      this.memory.set(token, { scope, text })
      return { host, port, value: token }
    })
    return { ...notes, passwords }
  }

  private open(scope: string, { host, port, value }: Password, secure: boolean) {
    try {
      const text =
        secure && value.startsWith('os:')
          ? this.storage.decryptString(Buffer.from(value.slice(3), 'base64'))
          : this.memory.get(value)?.text
      if (!text) return
      const [saved, user, number, password] = JSON.parse(text)
      if (saved === scope && user === host && number === port && typeof password === 'string')
        return password
    } catch {
      /* Keep the token if the user's keyring is unavailable. */
    }
  }

  visible(scope: string, notes: Notes, secure: boolean): Notes {
    return {
      ...notes,
      passwords: notes.passwords.map((row) => ({
        host: row.host,
        port: row.port,
        value: '',
        saved: !!this.open(scope, row, secure),
      })),
    }
  }

  credentials(scope: string, notes: Notes, secure: boolean): Password[] {
    return notes.passwords.flatMap((row) => {
      const value = this.open(scope, row, secure)
      return value ? [{ host: row.host, port: row.port, value }] : []
    })
  }

  forget(scope: string, keep?: Notes) {
    for (const [token, entry] of this.memory)
      if (entry.scope === scope && !keep?.passwords.some((p) => p.value === token))
        this.memory.delete(token)
  }
}

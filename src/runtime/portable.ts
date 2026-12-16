import { resolveSessionDataDir, SqliteSessionStore } from '@cline/sdk'
import { basename, dirname, join } from 'node:path'
import { existsSync } from 'node:fs'

// SDK 0.2.2 indexes transcripts by absolute path. A copied profile must read,
// update and delete its own files even when the original is still accessible.
export function relocatePortableHistory() {
  const store = new SqliteSessionStore()
  if (!existsSync(store.sessionDbPath())) return
  const root = resolveSessionDataDir()
  try {
    const rows = store.queryAll<{ id: string; path: string }>(
      'SELECT session_id AS id, messages_path AS path FROM sessions WHERE is_subagent = 0 AND messages_path IS NOT NULL',
    )
    for (const { id, path } of rows) {
      if (
        !/^[\w-]+$/.test(id) ||
        basename(dirname(path)) !== id ||
        basename(path) !== id + '.messages.json'
      )
        continue
      const local = join(root, id, basename(path))
      if (local !== path)
        store.run('UPDATE sessions SET messages_path = ? WHERE session_id = ?', [local, id])
    }
  } finally {
    store.close()
  }
}

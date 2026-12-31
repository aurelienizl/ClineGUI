import { app, utilityProcess } from 'electron'
import { delimiter, join } from 'node:path'
import { defaults } from './preferences'
import type { EventData } from '../shared/api'
import type { Work, WorkResult, RuntimeRequest, RuntimeResponse } from '../shared/runtime'

export function createRuntimeClient(onActivity: (event: EventData) => void) {
  let worker: Electron.UtilityProcess | undefined
  let nextId = 0
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void }
  >()
  function startWorker() {
    const env: NodeJS.ProcessEnv = { ...process.env, CLINE_DIR: join(app.getPath('userData'), 'cline') }
    const key =
      process.platform === 'win32' ? (Object.keys(env).find((k) => /^path$/i.test(k)) ?? 'Path') : 'PATH'
    env[key] = [join(defaults(), 'cli'), env[key]].filter(Boolean).join(delimiter)
    const child = utilityProcess.fork(join(import.meta.dirname, 'worker.mjs'), [], {
      serviceName: 'Cline runtime',
      env,
    })
    child.on('message', (message: RuntimeResponse) => {
      if ('event' in message) {
        onActivity(message.event)
        return
      }
      const { id } = message
      const task = pending.get(id)
      if ('error' in message) task?.reject(Error(message.error))
      else task?.resolve(message.value)
      pending.delete(id)
    })
    child.on('exit', () => {
      worker = undefined
      for (const entry of pending.values())
        entry.reject(Error('Cline stopped. Retry to restart the runtime.'))
      pending.clear()
    })
    return child
  }

  function request<T extends Work>(work: T): Promise<WorkResult<T['name']>> {
    const child = (worker ??= startWorker())
    return new Promise<unknown>((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      try {
        child.postMessage({ id, work } satisfies RuntimeRequest)
      } catch (error) {
        pending.delete(id)
        reject(error)
      }
    }) as Promise<WorkResult<T['name']>>
  }

  async function shutdown() {
    if (worker) {
      const handle = worker
      await Promise.race([
        request({ name: 'shutdown' }).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2000).unref()),
      ])
      handle.kill()
    }
  }
  return { request, shutdown }
}

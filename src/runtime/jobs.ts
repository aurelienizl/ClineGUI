import { resultText } from './activity.ts'
import { credentialWarning } from '../shared/credentials.ts'
import { spawn, execFile, type ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'
import { createWriteStream } from 'node:fs'
import { finished } from 'node:stream/promises'
import { createTool, type AgentHooks } from '@cline/sdk'
import { pageSize } from '../shared/task.ts'
import { maxBytes, previewSize, TaskStore } from './task-store.ts'

type Job = { dir: string; stop: () => void; done: Promise<void> }

export class Jobs {
  private active = new Map<string, Job>()

  private notify: (session: string, count: number) => void
  constructor(notify: (session: string, count: number) => void = () => {}) {
    this.notify = notify
  }
  private changed(store: TaskStore) {
    this.notify(store.session, [...this.active.values()].filter((job) => job.dir === store.dir).length)
  }
  list(store: TaskStore) {
    return store.list(this.active)
  }

  async start(store: TaskStore, command: string) {
    if (typeof command !== 'string' || !command.trim() || command.includes('\0'))
      throw Error('Provide a shell command.')
    const entry = await store.create(command)
    const win = process.platform === 'win32'
    let child: ChildProcessByStdio<null, Readable, Readable>
    try {
      child = spawn(
        win ? 'powershell.exe' : '/bin/bash',
        win ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command],
        {
          cwd: store.folder,
          windowsHide: true,
          detached: !win,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
    } catch (error) {
      await store.remove(entry.id)
      throw error
    }
    const sink = createWriteStream(store.path(entry.id))
    let stopped = false
    const stop = () => {
      if (stopped || !child.pid) return
      stopped = true
      if (win)
        execFile(
          'taskkill.exe',
          ['/pid', String(child.pid), '/T', '/F'],
          { windowsHide: true },
          (err) => {
            if (err) child.kill()
          },
        )
      else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill()
        }
      }
    }
    const resume = () => {
      child.stdout.resume()
      child.stderr.resume()
    }
    sink.on('drain', resume)
    const drained = finished(sink).catch(() => {
      entry.warning = 'Output incomplete. Check free disk space.'
      resume()
    })
    function append(data: Buffer) {
      if (sink.destroyed) return
      const part = data.subarray(0, maxBytes - entry.bytes)
      if (part.length < data.length) entry.warning = 'Only the first 32 MiB retained.'
      entry.bytes += part.length
      if (part.length && !sink.write(part)) {
        child.stdout.pause()
        child.stderr.pause()
      }
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    child.on('error', (e) => {
      entry.warning = e.message
    })
    const done = new Promise<number | null>((resolve) => child.once('close', resolve))
      .then(async (code) => {
        sink.end()
        await drained
        entry.state = stopped ? 'stopped' : code === 0 ? 'completed' : 'failed'
        entry.code = code ?? undefined
        entry.ended = Date.now()
        entry.bytes = sink.bytesWritten
        await store.record(entry)
      })
      .finally(() => {
        this.active.delete(entry.id)
        this.changed(store)
      })
    // A failed metadata write is shown as interrupted by the next list().
    void done.catch(() => {})
    this.active.set(entry.id, { dir: store.dir, stop, done })
    this.changed(store)
    return entry.id
  }

  async stop(store: TaskStore, id: string) {
    const job = this.active.get(id)
    if (!job || job.dir !== store.dir) throw Error('Job is no longer running in this task.')
    job.stop()
    await job.done
  }

  async remove(store: TaskStore, id: string) {
    if (this.active.has(id)) throw Error('Stop this job before removing its output.')
    await store.remove(id)
  }

  async shutdown(store?: TaskStore) {
    const jobs = [...this.active.values()].filter((job) => !store || job.dir === store.dir)
    for (const job of jobs) job.stop()
    await Promise.allSettled(jobs.map((job) => job.done))
  }
}

const idField = { type: 'string', description: 'The job or saved output ID from this task.' }
export function taskTools(store: TaskStore, jobs: Jobs, act: boolean) {
  const read = createTool({
    name: 'read_output',
    description:
      'Read saved output in UTF-8 byte ranges. Offset defaults to 0. Negative offsets count from the end. Continue at next.',
    inputSchema: {
      type: 'object',
      properties: {
        id: idField,
        offset: { type: 'integer' },
        length: { type: 'integer', minimum: 1, maximum: pageSize },
      },
      required: ['id'],
      additionalProperties: false,
    },
    execute: (input: unknown) => {
      const { id, offset, length } = input as { id: string; offset?: number; length?: number }
      return store.page(id, offset, length)
    },
  })
  const list = createTool({
    name: 'job_status',
    description:
      'List local jobs and saved tool outputs in this task, newest first. Includes running state, byte count and exit code.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: async () => ({ output: await jobs.list(store) }),
  })
  if (!act) return [list, read]
  const start = createTool({
    name: 'job_start',
    description:
      'Start a background shell command in the local workspace. Returns immediately. Use job_status and read_output to inspect it later, even on a later turn.',
    inputSchema: {
      type: 'object',
      properties: { command: { type: 'string' } },
      required: ['command'],
      additionalProperties: false,
    },
    retryable: false,
    executionMode: 'sequential',
    execute: async (input: unknown) => ({
      output: {
        id: await jobs.start(store, (input as { command: string }).command),
        state: 'started',
      },
    }),
  })
  const cancel = createTool({
    name: 'job_cancel',
    description: 'Stop a local background job and keep its output.',
    inputSchema: {
      type: 'object',
      properties: { id: idField },
      required: ['id'],
      additionalProperties: false,
    },
    retryable: false,
    executionMode: 'sequential',
    execute: async (input: unknown) => {
      await jobs.stop(store, (input as { id: string }).id)
      return 'Job stopped.'
    },
  })
  return [list, read, start, cancel]
}

export function outputHooks(store: TaskStore, mask: (text: string) => string): AgentHooks {
  return {
    async afterTool({ tool, result }) {
      const images: unknown[] = []
      const text = resultText(tool.name, result.output, images)
      if (!text) return
      if (mask(text) !== text) return { result: { ...result, output: credentialWarning, isError: true } }
      if (tool.name === 'read_output' || tool.name === 'ask_question' || text.length <= previewSize)
        return
      const preview = await store.capture(tool.name, text)
      const output = images.length ? [{ type: 'text', text: preview }, ...images] : preview
      return { result: { ...result, output } }
    },
  }
}

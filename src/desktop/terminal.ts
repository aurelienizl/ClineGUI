import { createRequire } from 'node:module'
import type { Commands } from '../shared/api'
import type { IPty } from 'node-pty'
import type { BrowserWindow } from 'electron'

let terminal: IPty | undefined
export function closeTerminal() {
  const last = terminal
  terminal = undefined
  last?.kill()
}
export function terminalAction(window: BrowserWindow, cwd: string, input: Commands['terminal'][0]) {
  if (input.action === 'close') return closeTerminal()
  if (!cwd) throw Error('Choose a workspace first.')
  if (input.action === 'write') return terminal?.write(input.data)
  const { action, cols, rows } = input
  if (
    !Number.isInteger(cols) ||
    !Number.isInteger(rows) ||
    cols < 2 ||
    rows < 1 ||
    cols > 2000 ||
    rows > 1000
  )
    throw Error('Invalid terminal size')
  if (action === 'resize') return terminal?.resize(cols, rows)
  if (action !== 'open' || terminal) return
  const pty: typeof import('node-pty') = createRequire(import.meta.url)('node-pty')
  const shell = process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || '/bin/bash'
  const child = pty.spawn(shell, [], {
    cwd,
    cols,
    rows,
    name: 'xterm-256color',
    env: { ...process.env, TERM: 'xterm-256color' },
  })
  terminal = child
  child.onData((chunk) => {
    if (!window.isDestroyed() && terminal === child) window.webContents.send('terminal', chunk)
  })
  child.onExit(() => {
    if (terminal !== child) return
    terminal = undefined
    if (!window.isDestroyed()) window.webContents.send('terminal', null)
  })
}

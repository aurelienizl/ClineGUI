import { createContext } from 'svelte'

export const [getErrorReporter, setErrorReporter] =
  createContext<(error: unknown, label?: string) => string>()

export const api = window.desktop.call
export const nameOf = (path: string) => path.split(/[\\/]/).pop() || path
export const reason = (e: unknown) =>
  String(e)
    .replace(/^.*?Error invoking remote method 'desktop': /, '')
    .replace(/^Error: /, '')

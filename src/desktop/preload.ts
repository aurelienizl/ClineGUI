import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, EventData } from '../shared/api'
const bridge: Bridge = {
  call: (name, arg) => ipcRenderer.invoke('desktop', name, arg),
  output(handler) {
    const listener = (_: unknown, text: string | null) => handler(text)
    ipcRenderer.on('terminal', listener)
    return () => ipcRenderer.removeListener('terminal', listener)
  },
  listen(handler) {
    const listener = (_: unknown, event: EventData) => handler(event)
    ipcRenderer.on('activity', listener)
    return () => ipcRenderer.removeListener('activity', listener)
  },
}
contextBridge.exposeInMainWorld('desktop', bridge)

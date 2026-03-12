import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  // State
  getState: () => ipcRenderer.invoke('get-state'),
  onStateUpdate: (callback: (state: unknown) => void) => {
    ipcRenderer.on('state-update', (_event, state) => callback(state));
  },
  // Placeholder methods — will be fleshed out in Phase 1B
  invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
});

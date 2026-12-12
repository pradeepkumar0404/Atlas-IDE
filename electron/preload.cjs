const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('forgeWindow', {
  minimize: () => ipcRenderer.send('forge-window:minimize'),
  toggleMaximize: () => ipcRenderer.send('forge-window:toggle-maximize'),
  close: () => ipcRenderer.send('forge-window:close'),
  openFile: () => ipcRenderer.invoke('forge-dialog:open-file'),
  openFolder: () => ipcRenderer.invoke('forge-dialog:open-folder'),
  createTerminal: dimensions => ipcRenderer.invoke('forge-terminal:create', dimensions),
  writeTerminal: (id, data) => ipcRenderer.send('forge-terminal:write', { id, data }),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('forge-terminal:resize', { id, cols, rows }),
  closeTerminal: id => ipcRenderer.send('forge-terminal:close', id),
  onTerminalData: callback => { const handler = (_event, value) => callback(value); ipcRenderer.on('forge-terminal:data', handler); return () => ipcRenderer.removeListener('forge-terminal:data', handler); },
  onTerminalExit: callback => { const handler = (_event, value) => callback(value); ipcRenderer.on('forge-terminal:exit', handler); return () => ipcRenderer.removeListener('forge-terminal:exit', handler); },
  pickExtensionFolder: () => ipcRenderer.invoke('forge-dialog:extension-folder'),
  readClipboard: () => ipcRenderer.invoke('forge-clipboard:read'),
  writeClipboard: value => ipcRenderer.invoke('forge-clipboard:write', value),
  aiStatus: () => ipcRenderer.invoke('forge-ai:status'),
  aiSaveKey: (provider, key) => ipcRenderer.invoke('forge-ai:save-key', provider, key),
  aiRemoveKey: provider => ipcRenderer.invoke('forge-ai:remove-key', provider),
  aiChat: (provider, payload) => ipcRenderer.invoke('forge-ai:chat', provider, payload),
  platform: process.platform,
  onBackendExit: callback => ipcRenderer.on('forge-backend-exit', (_event, detail) => callback(detail)),
});

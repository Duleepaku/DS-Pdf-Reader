const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  onOpenFile: (cb) => ipcRenderer.on('open-file', (_e, f) => cb(f))
});

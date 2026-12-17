const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novaCapture', {
  getPrimaryScreen: () => ipcRenderer.invoke('novastream:get-primary-screen')
});

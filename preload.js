const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novaCapture', {
  getPrimaryScreen: () => ipcRenderer.invoke('novastream:get-primary-screen'),
  sendMouseInput: (input) => ipcRenderer.send('novastream:mouse-input', input)
});

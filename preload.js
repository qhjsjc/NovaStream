const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novaCapture', {
  getPrimaryScreen: () => ipcRenderer.invoke('novastream:get-primary-screen'),
  getScreenList: () => ipcRenderer.invoke('novastream:get-screen-list'),
  getScreenSource: (displayId) => ipcRenderer.invoke('novastream:get-screen-source', displayId),
  sendMouseInput: (input) => ipcRenderer.send('novastream:mouse-input', input),
  sendTextInput: (text) => ipcRenderer.send('novastream:text-input', text)
});

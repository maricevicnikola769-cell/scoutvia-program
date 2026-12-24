// Most između trake pregledača (ui.html) i glavnog dela programa. Stranice sajtova ovo ne vide.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pregledac', {
  posalji: (cmd, arg) => ipcRenderer.send('ui', cmd, arg),
  naStanje: cb => ipcRenderer.on('stanje', (e, s) => cb(s)),
  naFokusAdrese: cb => ipcRenderer.on('fokus-adresa', () => cb())
});

// Ubacuje se u kartice pregledača. Stranicama daje samo jednu stvar: "napravi PDF izveštaja".
// Program sam proverava da zahtev dolazi sa tvoje Scoutvia adrese; ostali sajtovi dobijaju odbijenicu.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ScoutviaRacunar', {
  pdf: ime => ipcRenderer.invoke('scoutvia-pdf', String(ime || ''))
});

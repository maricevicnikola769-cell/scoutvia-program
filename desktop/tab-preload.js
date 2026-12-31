// Ubacuje se u kartice pregledača.
// Scoutvia stranicama daje "napravi PDF izveštaja"; program proverava da zahtev dolazi sa tvoje Scoutvia adrese.
// Strani istorije (lokalni fajl istorija.html) daje čitanje i brisanje istorije; ostali sajtovi dobijaju odbijenicu.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ScoutviaRacunar', {
  pdf: ime => ipcRenderer.invoke('scoutvia-pdf', String(ime || '')),
  traziIProcitaj: (upit, n, jezik, zatvori) => ipcRenderer.invoke('scoutvia-trazi', String(upit || ''), Number(n) || 5, String(jezik || 'sr'), !!zatvori)
});
if (location.protocol === 'file:' && location.pathname.endsWith('/istorija.html')) {
  contextBridge.exposeInMainWorld('ScoutviaIstorija', {
    lista: () => ipcRenderer.invoke('istorija', 'lista'),
    obrisi: url => ipcRenderer.invoke('istorija', 'obrisi', String(url || '')),
    obrisiSve: () => ipcRenderer.invoke('istorija', 'obrisi-sve')
  });
}

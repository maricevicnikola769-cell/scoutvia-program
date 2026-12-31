// Scoutvia pregledač za računar: pravi pregledač sa karticama, trakom za adresu i dugmićima
// nazad / napred / osveži / početna. Početna stranica je tvoja Scoutvia (adresa u config.json,
// ili je GitHub upiše pri pravljenju). Reči u traci za adresu se traže preko Scoutvia.
const { app, BrowserWindow, WebContentsView, ipcMain, Menu, clipboard, session, shell, dialog, net } = require('electron');
const path = require('path');
const fs = require('fs');
// ---------- Prevod strane (Google prevodilac) ----------
const LATINICA = (() => { try { return fs.readFileSync(path.join(__dirname, 'latinica.js'), 'utf8'); } catch { return ''; } })();
const latinica = new Set();   // kartice prevedene na srpski latinicu
const jePrevod = u => { try { return new URL(u).hostname.endsWith('.translate.goog'); } catch { return false; } };
function originalAdresa(u) {
  try {
    const x = new URL(u); if (!x.hostname.endsWith('.translate.goog')) return u;
    x.hostname = x.hostname.slice(0, -'.translate.goog'.length).replace(/--/g, '~~').replace(/-/g, '.').replace(/~~/g, '-');
    for (const k of [...x.searchParams.keys()]) if (k.startsWith('_x_tr_')) x.searchParams.delete(k);
    return x.href;
  } catch { return u; }
}
function prevodMeni(wc) {
  if (!wc) return [];
  const izvor = originalAdresa(wc.getURL()), moze = /^https?:/.test(izvor) && !izvor.startsWith('file:');
  const idi = (tl, lat) => { if (lat) latinica.add(wc.id); else latinica.delete(wc.id);
    wc.loadURL('https://translate.google.com/translate?' + new URLSearchParams({ sl: 'auto', tl, hl: 'sr', u: izvor })).catch(() => {}); };
  const l = [
    { label: 'Srpski (latinica)', enabled: moze, click: () => idi('sr', true) },
    { label: 'Srpski (ćirilica)', enabled: moze, click: () => idi('sr', false) },
    { label: 'Engleski', enabled: moze, click: () => idi('en', false) },
    { label: 'Nemački', enabled: moze, click: () => idi('de', false) }
  ];
  if (jePrevod(wc.getURL())) l.push({ type: 'separator' }, { label: 'Prikaži original', click: () => { latinica.delete(wc.id); wc.loadURL(izvor).catch(() => {}); } });
  return l;
}

// ---------- Dodaci: podešavanja, reklame, tamni režim, čitanje, istorija ----------
const citajFajl = f => { try { return fs.readFileSync(path.join(__dirname, f), 'utf8'); } catch { return ''; } };
const CITANJE = citajFajl('citanje.js'), TAMNO = citajFajl('tamno.css');
const REKLAME = citajFajl('reklame.txt').split(/\r?\n/).map(x => x.trim().toLowerCase()).filter(x => x && !x.startsWith('#'));
const blokiran = h => REKLAME.some(d => h === d || h.endsWith('.' + d));
const POD = () => path.join(app.getPath('userData'), 'podesavanja.json');
const pod = { tamno: false, reklame: true };
function ucitajPod() { try { Object.assign(pod, JSON.parse(fs.readFileSync(POD(), 'utf8'))); } catch {} }
function sacuvajPod() { try { fs.writeFileSync(POD(), JSON.stringify(pod)); } catch {} }
const PRIVATNO = 'scoutvia-privatno';     // bez "persist:" = sve se briše kad zatvoriš program
// Dozvole sajtovima: samo bezopasne (ceo ekran za video, kopiranje); kamera, lokacija i ostalo su odbijeni
const DOZVOLJENO = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'];
const podesene = new WeakSet();
function podesiSesiju(ses) {
  if (podesene.has(ses)) return; podesene.add(ses);
  ses.setPermissionRequestHandler((wc, dozvola, odgovor) => odgovor(DOZVOLJENO.includes(dozvola)));
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
    if (pod.reklame && d.resourceType !== 'mainFrame') { try { if (blokiran(new URL(d.url).hostname.toLowerCase())) return cb({ cancel: true }); } catch {} }
    cb({});
  });
}
// Istorija (samo na ovom računaru; privatne kartice se ne pamte)
const IST = () => path.join(app.getPath('userData'), 'istorija.json');
let istorija = null, istTajmer = null;
function ist() { if (!istorija) { try { istorija = JSON.parse(fs.readFileSync(IST(), 'utf8')); } catch {} if (!Array.isArray(istorija)) istorija = []; } return istorija; }
function sacuvajIst() { clearTimeout(istTajmer); istTajmer = setTimeout(() => { try { fs.writeFileSync(IST(), JSON.stringify(ist().slice(0, 3000))); } catch {} }, 1500); }
function upisiIst(k) {
  if (k.privatna) return;
  const wc = k.view.webContents, u = wc.getURL();
  if (!/^https?:/i.test(u)) return;
  const l = ist(), naslov = wc.getTitle() || '';
  if (l[0] && l[0].url === u) { if (naslov) l[0].naslov = naslov; }
  else l.unshift({ url: u, naslov, vreme: Date.now() });
  if (l.length > 3000) l.length = 3000;
  sacuvajIst();
}

const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const URL_APP = String(cfg.url || '').replace(/\/+$/, '');
const IMA_SCOUTVIA = (() => { try { return !new URL(URL_APP).host.startsWith('upisi-id-projekta'); } catch { return false; } })();
const UI_H = 86;                 // visina trake sa karticama i trake za adresu
const OFFLINE = path.join(__dirname, 'offline.html');
const SESIJA = () => path.join(app.getPath('userData'), 'sesija.json');

// Neki sajtovi odbijaju nepoznate pregledače: predstavljamo se kao obični Chrome
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|scoutvia-desktop|Scoutvia)\/\S+/g, '');
if (!app.requestSingleInstanceLock()) app.quit();

let win, aktivna = null, sledeciId = 1, puniEkran = false;
const kartice = new Map();       // id -> { id, view, greska }

const pocetna = () => IMA_SCOUTVIA ? URL_APP : 'file://' + OFFLINE.replace(/\\/g, '/') + '?greska=adresa';

// Šta je upisano u traku: adresa sajta ili reči za pretragu
function uAdresu(tekst, privatna = false) {
  const t = String(tekst || '').trim();
  if (!t) return privatna ? 'about:blank' : pocetna();
  if (/^(https?|file):\/\//i.test(t)) return t;
  // localhost i IP adrese u kućnoj mreži idu preko http, ostali sajtovi preko https
  if (/^(localhost|127\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?(\/\S*)?$/i.test(t)) return 'http://' + t;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(t)) return 'https://' + t;
  // privatna kartica nije prijavljena na Scoutvia, pa traži preko Brave pretraživača
  return IMA_SCOUTVIA && !privatna ? `${URL_APP}/?tab=2&q=${encodeURIComponent(t)}` : `https://search.brave.com/search?q=${encodeURIComponent(t)}`;
}
const bezbedno = u => /^(https?:|file:)/i.test(u);

function granice() {
  const [w, h] = win.getContentSize();
  return puniEkran ? { x: 0, y: 0, width: w, height: h } : { x: 0, y: UI_H, width: w, height: Math.max(0, h - UI_H) };
}

// ---------- Stanje za traku (kartice, adresa, dugmad) ----------
let zakazano = false;
function javi() {
  if (zakazano || !win) return; zakazano = true;
  setTimeout(() => {
    zakazano = false; if (!win || win.isDestroyed()) return;
    const lista = [...kartice.values()].map(k => {
      const wc = k.view.webContents;
      return { id: k.id, naslov: (k.privatna ? '🕶 ' : '') + (k.greska ? 'Nema veze' : (wc.getURL() === 'about:blank' ? (k.privatna ? 'Privatna kartica' : 'Nova kartica') : wc.getTitle() || 'Nova kartica')), ikona: k.ikona || '',
        ucitava: wc.isLoading(), adresa: k.greska || prikaziAdresu(wc.getURL()) };
    });
    const a = kartice.get(aktivna), wc = a?.view.webContents;
    win.webContents.send('stanje', { lista, aktivna, nazad: !!wc?.navigationHistory.canGoBack(), napred: !!wc?.navigationHistory.canGoForward(),
      zum: wc ? Math.round(wc.getZoomFactor() * 100) : 100 });
    const naslov = a ? (a.greska ? 'Nema veze' : wc.getTitle()) : '';
    win.setTitle(naslov ? naslov + ' – Scoutvia' : 'Scoutvia');
  }, 30);
}
function prikaziAdresu(u) { return u === 'about:blank' || u.startsWith('file:') && (u.includes('offline.html') || u.includes('istorija.html')) ? '' : u; }

// ---------- Kartice ----------
function novaKartica(url = pocetna(), aktiviraj = true, posle = aktivna, privatna = false) {
  const id = sledeciId++;
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'tab-preload.js'),
    ...(privatna ? { partition: PRIVATNO } : {}) } });
  view.setBackgroundColor('#ffffff');
  podesiSesiju(view.webContents.session);
  const k = { id, view, greska: '', ikona: '', privatna, tamnoKljuc: null };
  // nova kartica ide odmah posle trenutne, kao u Chrome-u
  const stare = [...kartice.entries()]; kartice.clear(); let ubacena = false;
  for (const [kid, kk] of stare) { kartice.set(kid, kk); if (kid === posle) { kartice.set(id, k); ubacena = true; } }
  if (!ubacena) kartice.set(id, k);

  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url: u }) => { if (bezbedno(u)) novaKartica(u, true, id, privatna); return { action: 'deny' }; });
  wc.on('page-title-updated', () => { javi(); upisiIst(k); });
  wc.on('page-favicon-updated', (e, ikone) => { k.ikona = ikone[0] || ''; javi(); });
  wc.on('did-start-loading', () => { k.greska = ''; javi(); });
  wc.on('did-stop-loading', javi);
  wc.on('did-navigate', () => { javi(); sacuvajSesiju(); upisiIst(k); });
  wc.on('did-navigate-in-page', (e, u, glavni) => { javi(); if (glavni) upisiIst(k); });
  wc.on('dom-ready', () => { k.tamnoKljuc = null; tamnoNa(k); });
  wc.on('did-fail-load', (e, kod, opis, u, glavni) => {
    if (!glavni || kod === -3 || !bezbedno(u)) return;
    k.greska = u; wc.loadFile(OFFLINE, { query: { u, kod: String(kod) } }).catch(() => {});
  });
  wc.on('enter-html-full-screen', () => { puniEkran = true; win.setFullScreen(true); view.setBounds(granice()); });
  wc.on('leave-html-full-screen', () => { puniEkran = false; win.setFullScreen(false); setTimeout(() => view.setBounds(granice()), 50); });
  wc.on('before-input-event', (e, input) => { if (precica(input)) e.preventDefault(); });
  wc.on('context-menu', (e, p) => meni(wc, p));
  // Prevod na srpski latinicu: Google prevodi na ćirilicu, pa je pretvaramo u latinicu
  wc.on('did-finish-load', () => { if (!jePrevod(wc.getURL())) latinica.delete(wc.id); else if (latinica.has(wc.id)) wc.executeJavaScript(LATINICA).catch(() => {}); });
  wc.on('zoom-changed', (e, smer) => { wc.setZoomFactor(Math.min(3, Math.max(.3, wc.getZoomFactor() + (smer === 'in' ? .1 : -.1)))); javi(); });

  view.setVisible(false);
  win.contentView.addChildView(view);
  wc.loadURL(url).catch(() => {});
  if (aktiviraj) aktivirajKarticu(id);
  javi(); sacuvajSesiju();
  return id;
}

function aktivirajKarticu(id) {
  const k = kartice.get(id); if (!k) return;
  for (const x of kartice.values()) x.view.setVisible(x.id === id);
  aktivna = id; k.view.setBounds(granice());
  k.view.webContents.focus();
  javi();
}

function zatvoriKarticu(id) {
  const k = kartice.get(id); if (!k) return;
  const ids = [...kartice.keys()], i = ids.indexOf(id);
  win.contentView.removeChildView(k.view);
  k.view.webContents.close();
  kartice.delete(id);
  // zatvorena poslednja privatna kartica: briši njene kolačiće, prijave i keš
  if (k.privatna && ![...kartice.values()].some(x => x.privatna)) { const ps = session.fromPartition(PRIVATNO); ps.clearStorageData().catch(() => {}); ps.clearCache().catch(() => {}); }
  if (!kartice.size) { novaKartica(); return; }
  if (aktivna === id) aktivirajKarticu(ids[i + 1] ?? ids[i - 1]);
  javi(); sacuvajSesiju();
}

const tren = () => kartice.get(aktivna)?.view.webContents;
function sledeca(smer) { const ids = [...kartice.keys()]; const i = ids.indexOf(aktivna); aktivirajKarticu(ids[(i + smer + ids.length) % ids.length]); }

// ---------- Prečice na tastaturi ----------
function precica(input) {
  if (input.type !== 'keyDown') return false;
  const c = input.control || input.meta, k = input.key.toLowerCase(), wc = tren();
  if (c && input.shift && k === 'n') { novaKartica('about:blank', true, aktivna, true); fokusAdresa(); return true; }
  if (c && k === 'd') { omiljeniDodaj(wc); return true; }
  if (c && k === 'h') { otvoriIstoriju(); return true; }
  if (c && k === 't') { novaKartica(); fokusAdresa(); return true; }
  if (c && k === 'w') { zatvoriKarticu(aktivna); return true; }
  if (c && k === 'l' || k === 'f6') { fokusAdresa(); return true; }
  if (c && k === 'tab') { sledeca(input.shift ? -1 : 1); return true; }
  if (k === 'f5' || c && k === 'r') { wc?.reload(); return true; }
  if (input.alt && k === 'arrowleft') { wc?.navigationHistory.goBack(); return true; }
  if (input.alt && k === 'arrowright') { wc?.navigationHistory.goForward(); return true; }
  if (input.alt && k === 'home') { wc?.loadURL(pocetna()); return true; }
  if (c && (k === '+' || k === '=')) { zum(.1); return true; }
  if (c && k === '-') { zum(-.1); return true; }
  if (c && k === '0') { wc?.setZoomFactor(1); javi(); return true; }
  if (k === 'f11') { win.setFullScreen(!win.isFullScreen()); return true; }
  if (k === 'escape' && wc?.isLoading()) { wc.stop(); return true; }
  if (c && /^[1-8]$/.test(k)) { const ids = [...kartice.keys()]; if (ids[+k - 1]) aktivirajKarticu(ids[+k - 1]); return true; }
  if (c && k === '9') { aktivirajKarticu([...kartice.keys()].pop()); return true; }
  return false;
}
function zum(d) { const wc = tren(); if (!wc) return; wc.setZoomFactor(Math.min(3, Math.max(.3, Math.round((wc.getZoomFactor() + d) * 10) / 10))); javi(); }
function fokusAdresa() { win.webContents.focus(); win.webContents.send('fokus-adresa'); }

// ---------- Meni na desni klik ----------
function meni(wc, p) {
  const s = [];
  if (p.linkURL && bezbedno(p.linkURL)) s.push(
    { label: 'Otvori link u novoj kartici', click: () => novaKartica(p.linkURL, false, aktivna, !!kartice.get(aktivna)?.privatna) },
    { label: 'Otvori link u privatnoj kartici', click: () => novaKartica(p.linkURL, false, aktivna, true) },
    { label: 'Kopiraj adresu linka', click: () => clipboard.writeText(p.linkURL) },
    ...(IMA_SCOUTVIA && /^https?:/i.test(p.linkURL) ? [{ label: '📲 Pošalji link na telefon', click: () => posaljiNaTelefon(null, p.linkURL, p.linkText) }] : []), { type: 'separator' });
  if (p.mediaType === 'image' && p.srcURL) s.push(
    { label: 'Otvori sliku u novoj kartici', click: () => novaKartica(p.srcURL, false) },
    { label: 'Sačuvaj sliku…', click: () => wc.downloadURL(p.srcURL) },
    { label: 'Kopiraj sliku', click: () => wc.copyImageAt(p.x, p.y) }, { type: 'separator' });
  if (p.isEditable) s.push({ label: 'Iseci', role: 'cut', enabled: p.editFlags.canCut }, { label: 'Kopiraj', role: 'copy', enabled: p.editFlags.canCopy },
    { label: 'Nalepi', role: 'paste', enabled: p.editFlags.canPaste }, { label: 'Izaberi sve', role: 'selectAll' }, { type: 'separator' });
  else if (p.selectionText) {
    const izbor = p.selectionText.trim().slice(0, 80);
    s.push({ label: 'Kopiraj', role: 'copy' }, { label: `Traži „${izbor.length > 30 ? izbor.slice(0, 30) + '…' : izbor}“ na Scoutvia`, click: () => novaKartica(uAdresu(izbor), true) });
    if (IMA_SCOUTVIA) s.push({ label: 'Napravi izveštaj za ovu ideju', click: () => novaKartica(`${URL_APP}/?izvestaj=1&ideja=${encodeURIComponent(p.selectionText.trim().slice(0, 600))}`, true) });
    s.push({ type: 'separator' });
  }
  if (IMA_SCOUTVIA && /^https?:/i.test(wc.getURL()) && !izScoutvia(wc)) s.push({ label: '🔍 Analiziraj ovu stranu (Scoutvia AI)', click: () => analiziraj(wc) },
    { label: '☆ Dodaj u omiljene', click: () => omiljeniDodaj(wc) }, { label: '📲 Pošalji na telefon', click: () => posaljiNaTelefon(wc) });
  if (/^https?:/i.test(wc.getURL())) s.push({ label: '📖 Režim čitanja', click: () => citanje(wc) });
  s.push({ label: 'Prevedi stranu', submenu: prevodMeni(wc) }, { type: 'separator' });
  s.push({ label: 'Nazad', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
    { label: 'Napred', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
    { label: 'Osveži', click: () => wc.reload() });
  Menu.buildFromTemplate(s).popup({ window: win });
}

// ---------- Sesija: otvorene kartice se vraćaju pri sledećem pokretanju ----------
let sesijaTajmer = null;
function sacuvajSesiju() {
  clearTimeout(sesijaTajmer);
  sesijaTajmer = setTimeout(() => {
    try {
      fs.writeFileSync(SESIJA(), JSON.stringify(stanjeSesije()));
    } catch {}
  }, 400);
}
function stanjeSesije() {
  const obicne = [...kartice.values()].filter(k => !k.privatna);
  const urls = obicne.map(k => k.greska || k.view.webContents.getURL()).filter(u => /^https?:/i.test(u));
  return { urls, aktivna: Math.max(0, obicne.findIndex(k => k.id === aktivna)) };
}
function ucitajSesiju() { try { const s = JSON.parse(fs.readFileSync(SESIJA(), 'utf8')); return Array.isArray(s.urls) ? s : null; } catch { return null; } }

// ---------- PDF izveštaja: Scoutvia stranica traži, program pravi PDF i pita gde da ga sačuva ----------
const izScoutvia = wc => { try { return IMA_SCOUTVIA && new URL(wc.getURL()).origin === new URL(URL_APP).origin; } catch { return false; } };
ipcMain.handle('scoutvia-pdf', async (e, ime) => {
  const wc = e.sender;
  if (![...kartice.values()].some(k => k.view.webContents === wc) || !izScoutvia(wc)) return { ok: false, greska: 'Nije dozvoljeno' };
  const naziv = String(ime || 'Izvestaj').replace(/[^\w.\- ]+/g, '_').slice(0, 90) || 'Izvestaj';
  const pdf = await wc.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4' });
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Sačuvaj izveštaj', defaultPath: path.join(app.getPath('documents'), naziv + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return { ok: false, otkazano: true };
  fs.writeFileSync(filePath, pdf);
  shell.openPath(filePath);
  return { ok: true, putanja: filePath };
});

// ---------- Traži i pročitaj: Scoutvia stranica traži, program otvori Google pretragu (vidljivo, kao da je korisnik ukucao),
// pročita rezultate i prvih nekoliko sajtova u skrivenom prozoru i vrati tekst stranici, koja ga šalje u projekat ----------
const spavaj = ms => new Promise(r => setTimeout(r, ms));
const IZVUCI_REZULTATE = `(() => {
  const iz = h => { try { const u = new URL(h, location.href); if (/(^|\\.)google\\./.test(u.hostname) && u.pathname === '/url') return u.searchParams.get('q') || u.searchParams.get('url') || ''; return u.href; } catch { return ''; } };
  const los = h => /(^|\\.)(google|youtube|gstatic|googleusercontent|googleadservices|doubleclick|blogger|schema)\\./.test(h) || /^(accounts|support|policies|maps)\\./.test(h);
  const vid = new Set(), out = [];
  const koren = document.querySelector('#rso') || document.querySelector('#search') || document.querySelector('#center_col') || document.querySelector('#main') || document.body;
  // prvo pravi rezultati (naslov u h3), pa svi ostali spoljni linkovi sa tekstom
  const linkovi = [...koren.querySelectorAll('a[href] h3, a[href] [role=heading]')].map(h => h.closest('a')).concat([...koren.querySelectorAll('a[href]')]);
  for (const a of linkovi) {
    const url = iz(a.getAttribute('href') || '');
    if (!/^https?:/.test(url)) continue;
    let host = ''; try { host = new URL(url).hostname; } catch { continue; }
    if (los(host) || vid.has(host)) continue;
    const h = a.querySelector('h3, [role=heading]'), naslov = ((h && h.innerText) || a.innerText || '').trim().split('\\n')[0];
    if (naslov.length < 6) continue;
    vid.add(host);
    const box = a.closest('div.MjjYud, div.g, div[data-hveid], div[data-sokoban-container]');
    out.push({ url, naslov: naslov.slice(0, 200), opis: box ? box.innerText.replace(naslov, '').trim().slice(0, 300) : '' });
    if (out.length >= 10) break;
  }
  return out;
})()`;
const STANJE_GOOGLE = `(() => ({ naslov: document.title, linkova: document.querySelectorAll('a[href]').length,
  robot: !!document.querySelector('#captcha-form, iframe[src*="recaptcha"], form[action*="sorry"]') || /unusual traffic|neuobičajen|nisam robot|not a robot/i.test(document.body ? document.body.innerText.slice(0, 3000) : ''),
  kolacici: !!document.querySelector('form[action*="consent"], #L2AGLb, button[aria-label*="Prihvati"], button[aria-label*="Accept"]') }))()`;
const CITAJ_STRANU = '(document.title + "\\n" + (document.body ? document.body.innerText : "")).replace(/\\n{3,}/g, "\\n\\n").slice(0, 6000)';
async function procitajUPozadini(url) {
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:scoutvia-citanje', images: false } });
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await Promise.race([w.loadURL(url), spavaj(15000)]).catch(() => {});
    await spavaj(1500);                                       // stranice koje sadržaj učitavaju naknadno
    const tekst = String(await Promise.race([w.webContents.executeJavaScript(CITAJ_STRANU, true), spavaj(4000).then(() => '')]) || '');
    const naslov = w.webContents.getTitle() || '';
    return tekst.length > 80 ? { url: w.webContents.getURL() || url, naslov, tekst } : null;
  } catch { return null; } finally { if (!w.isDestroyed()) w.destroy(); }
}
// Nađeni sajt se otvara u novoj kartici (vidiš šta je program našao); tekst se čita iz te kartice
async function procitajUKartici(url, posle) {
  const id = novaKartica(url, false, posle);
  const wc = kartice.get(id)?.view.webContents; if (!wc) return null;
  try {
    for (let i = 0; i < 30 && !wc.isDestroyed(); i++) { await spavaj(500); if (!wc.isLoading() && i > 2) break; }   // do 15 s
    await spavaj(1200);
    if (wc.isDestroyed()) return null;
    const tekst = String(await Promise.race([wc.executeJavaScript(CITAJ_STRANU, true), spavaj(4000).then(() => '')]) || '');
    return tekst.length > 80 ? { url: originalAdresa(wc.getURL()) || url, naslov: wc.getTitle() || '', tekst, kartica: id } : null;
  } catch { return null; }
}
let traziRadi = false;
ipcMain.handle('scoutvia-trazi', async (e, upit, n, jezik, zatvori) => {
  const wc = e.sender, izvor = [...kartice.values()].find(k => k.view.webContents === wc);
  if (!izvor || !izScoutvia(wc)) return { ok: false, greska: 'Nije dozvoljeno' };
  upit = String(upit || '').trim().slice(0, 200); n = Math.max(1, Math.min(8, Number(n) || 5));
  if (!upit) return { ok: false, greska: 'Upiši šta da tražim.' };
  if (traziRadi) return { ok: false, greska: 'Već tražim nešto drugo. Sačekaj da završi.' };
  traziRadi = true;
  try {
    const jz = /^(sr|en|de|nl|fr|it|es|ru|hu|ro)$/.test(String(jezik)) ? jezik : 'sr';
    const id = novaKartica('https://www.google.com/search?hl=' + jz + (jz !== 'sr' ? '&lr=lang_' + jz : '') + '&num=10&q=' + encodeURIComponent(upit), true, izvor.id);
    const g = kartice.get(id)?.view.webContents;
    let rez = [], st = null;
    for (let i = 0; i < 180 && g && !g.isDestroyed(); i++) {   // do 3 minuta: korisnik može da reši „Nisam robot“ ili kolačiće
      await spavaj(1000);
      const u = g.getURL();
      if (/\/sorry\/|consent\.|captcha/i.test(u)) continue;
      st = await g.executeJavaScript(STANJE_GOOGLE, true).catch(() => null);
      if (st && (st.robot || st.kolacici)) continue;
      rez = await g.executeJavaScript(IZVUCI_REZULTATE, true).catch(() => []);
      if (rez.length) break;
      if (i > 25) break;                                          // strana je tu, ali bez rezultata
    }
    if (!g || g.isDestroyed()) return { ok: false, greska: 'Kartica sa pretragom je zatvorena.' };
    if (!rez.length) return { ok: false, google: false, greska: 'Na Google strani nisam našao rezultate' + (st ? ` (strana: „${String(st.naslov).slice(0, 60)}“, linkova: ${st.linkova}${st.robot ? ', traži „Nisam robot“' : ''}${st.kolacici ? ', pita za kolačiće' : ''})` : '') + '.' };
    const strane = (await Promise.all(rez.slice(0, n).map(r => procitajUKartici(r.url, id).then(x => x && { ...x, naslov: r.naslov || x.naslov, opis: r.opis }))))
      .filter(Boolean);
    if (kartice.has(izvor.id)) aktivirajKarticu(izvor.id);   // nazad na Scoutvia; kartice sa pretragom i sajtovima ostaju otvorene
    if (zatvori) for (const k of [...strane.map(x => x.kartica), id]) if (k && kartice.has(k)) zatvoriKarticu(k);   // automatska pretraga: kartice ranijih pretraga se zatvaraju
    return { ok: true, upit, rezultati: rez.slice(0, 10), strane };
  } finally { traziRadi = false; }
});

// ---------- Analiziraj ovu stranu: tekst strane ide Scoutvia AI-ju, analiza se otvara u novoj kartici ----------
async function analiziraj(wc) {
  if (!wc || !IMA_SCOUTVIA) return;
  const u = originalAdresa(wc.getURL());
  if (!/^https?:/i.test(u) || izScoutvia(wc)) { dialog.showMessageBox(win, { type: 'info', message: 'Otvori neki sajt (npr. konkurenta), pa klikni „Analiziraj“.' }); return; }
  let tekst = '';
  try { tekst = String(await wc.executeJavaScript('(document.title + "\\n" + (document.body ? document.body.innerText : "")).slice(0, 20000)', true) || ''); } catch {}
  const id = novaKartica(URL_APP + '/analiza.html?t=1&url=' + encodeURIComponent(u));
  const nwc = kartice.get(id)?.view.webContents; if (!nwc) return;
  nwc.once('did-finish-load', () => {
    if (izScoutvia(nwc)) nwc.executeJavaScript(`window.__scoutviaTekst=${JSON.stringify(tekst)};window.dispatchEvent(new Event('scoutvia-tekst'))`).catch(() => {});
  });
}

// ---------- Omiljeni, slanje na telefon, istorija, čitanje, tamni režim ----------
const jeSajt = wc => !!wc && /^https?:/i.test(wc.getURL()) && !izScoutvia(wc);
function omiljeniDodaj(wc) {
  if (!IMA_SCOUTVIA) return;
  if (!jeSajt(wc)) { novaKartica(URL_APP + '/omiljeni.html'); return; }
  novaKartica(URL_APP + '/omiljeni.html?' + new URLSearchParams({ dodaj: originalAdresa(wc.getURL()), naslov: wc.getTitle() || '' }));
}
function posaljiNaTelefon(wc, url, naslov) {
  if (!IMA_SCOUTVIA) return;
  const u = url || (jeSajt(wc) ? originalAdresa(wc.getURL()) : '');
  if (!u) return;
  novaKartica(URL_APP + '/omiljeni.html?' + new URLSearchParams({ posalji: u, naslov: String(naslov || (url ? '' : wc.getTitle()) || '').slice(0, 200), od: 'racunar' }));
}
function otvoriIstoriju() {
  const k = [...kartice.values()].find(x => !x.privatna && x.view.webContents.getURL().includes('istorija.html'));
  if (k) { aktivirajKarticu(k.id); k.view.webContents.reload(); return; }
  const id = novaKartica('about:blank'); kartice.get(id)?.view.webContents.loadFile(path.join(__dirname, 'istorija.html')).catch(() => {});
}
const jeIstorija = wc => { try { const u = new URL(wc.getURL()); return u.protocol === 'file:' && u.pathname.endsWith('/istorija.html'); } catch { return false; } };
ipcMain.handle('istorija', (e, cmd, arg) => {
  if (!jeIstorija(e.sender) || ![...kartice.values()].some(k => k.view.webContents === e.sender && !k.privatna)) return null;
  if (cmd === 'obrisi-sve') { istorija = []; sacuvajIst(); }
  else if (cmd === 'obrisi') { const u = String(arg || ''); istorija = ist().filter(x => x.url !== u); sacuvajIst(); }
  return ist().slice(0, 3000);
});
async function citanje(wc) {
  if (!wc || !CITANJE) return;
  try {
    const r = await wc.executeJavaScript(CITANJE, true);
    if (r === 'malo') dialog.showMessageBox(win, { type: 'info', message: 'Na ovoj strani nema dovoljno teksta za režim čitanja.', detail: 'Najbolje radi na člancima, vestima i blogovima.' });
  } catch {}
}
function tamnoNa(k) {
  const wc = k.view.webContents;
  if (k.tamnoKljuc) { wc.removeInsertedCSS(k.tamnoKljuc).catch(() => {}); k.tamnoKljuc = null; }
  if (pod.tamno && TAMNO && /^https?:/i.test(wc.getURL())) wc.insertCSS(TAMNO, { cssOrigin: 'user' }).then(x => { k.tamnoKljuc = x; }).catch(() => {});
}
function glavniMeni(wc) {
  const sajt = jeSajt(wc) && IMA_SCOUTVIA;
  return [
    { label: '🔍 Analiziraj ovu stranu', enabled: sajt, click: () => analiziraj(wc) },
    { label: '☆ Dodaj u omiljene', accelerator: 'Ctrl+D', enabled: sajt, click: () => omiljeniDodaj(wc) },
    { label: '⭐ Omiljeni sajtovi', enabled: IMA_SCOUTVIA, click: () => novaKartica(URL_APP + '/omiljeni.html') },
    { label: '📁 Sačuvani projekti', enabled: IMA_SCOUTVIA, click: () => novaKartica(URL_APP + '/projekti.html') },
    { label: '📲 Pošalji na telefon', enabled: sajt, click: () => posaljiNaTelefon(wc) },
    { label: '🕘 Istorija', accelerator: 'Ctrl+H', click: otvoriIstoriju },
    { type: 'separator' },
    { label: '🕶 Nova privatna kartica', accelerator: 'Ctrl+Shift+N', click: () => { novaKartica('about:blank', true, aktivna, true); fokusAdresa(); } },
    { label: '📖 Režim čitanja', enabled: !!wc && /^https?:/i.test(wc.getURL()), click: () => citanje(wc) },
    { label: '🌙 Tamni režim za sve sajtove', type: 'checkbox', checked: pod.tamno, click: () => { pod.tamno = !pod.tamno; sacuvajPod(); for (const x of kartice.values()) tamnoNa(x); } },
    { label: '🛡 Blokiraj reklame', type: 'checkbox', checked: pod.reklame, click: () => { pod.reklame = !pod.reklame; sacuvajPod(); wc?.reload(); } },
    { type: 'separator' },
    { label: '⬆ Proveri da li ima nova verzija', click: () => proveriAzuriranje(true) },
    { label: 'Scoutvia ' + app.getVersion(), enabled: false }
  ];
}

// ---------- Ažuriranje: nova verzija sa GitHub-a (Releases) ----------
const REPO = 'maricevicnikola769-cell/scoutvia-program';
const novija = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let azurira = false;
async function proveriAzuriranje(rucno) {
  if (azurira) return; azurira = true;
  try {
    const r = await net.fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { 'User-Agent': 'Scoutvia', Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('GitHub je vratio ' + r.status);
    const d = await r.json(), v = String(d.tag_name || '').replace(/^.*?v(?=\d)/, ''), exe = (d.assets || []).find(a => /\.exe$/i.test(a.name));
    if (!exe || !/^\d+\.\d+\.\d+$/.test(v) || !novija(v, app.getVersion())) {
      if (rucno) dialog.showMessageBox(win, { type: 'info', message: 'Imaš najnoviju verziju (' + app.getVersion() + ').' });
      return;
    }
    const { response } = await dialog.showMessageBox(win, { type: 'info', buttons: ['Preuzmi i instaliraj', 'Kasnije'], defaultId: 0, cancelId: 1,
      message: 'Stigla je nova verzija Scoutvia ' + v, detail: 'Sada imaš ' + app.getVersion() + '. Preuzimanje traje oko minut (napredak se vidi na ikonici dole na traci), zatim se otvara instalacija.' });
    if (response !== 0) return;
    const q = await net.fetch(exe.browser_download_url);
    if (!q.ok || !q.body) throw new Error('preuzimanje nije uspelo (' + q.status + ')');
    const ukupno = +q.headers.get('content-length') || exe.size || 0, delovi = [], rd = q.body.getReader();
    let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; delovi.push(Buffer.from(value)); n += value.length; if (ukupno && win) win.setProgressBar(n / ukupno); }
    win?.setProgressBar(-1);
    if (n < 1e6 || ukupno && n !== ukupno) throw new Error('fajl nije preuzet ceo');
    const fajl = path.join(app.getPath('temp'), exe.name.replace(/[^\w.\-]/g, '_'));
    fs.writeFileSync(fajl, Buffer.concat(delovi));
    const g = await shell.openPath(fajl);
    if (g) throw new Error(g);
    setTimeout(() => app.quit(), 1500);
  } catch (e) {
    win?.setProgressBar(-1);
    if (rucno) dialog.showMessageBox(win, { type: 'warning', message: 'Provera nove verzije nije uspela.', detail: String(e.message || e) });
  } finally { azurira = false; }
}

// ---------- Komande iz trake ----------
ipcMain.on('ui', (e, cmd, arg) => {
  if (!win || e.sender !== win.webContents) return;   // samo naša traka sme da šalje komande
  const wc = tren();
  switch (cmd) {
    case 'nova': novaKartica(); fokusAdresa(); break;
    case 'zatvori': zatvoriKarticu(+arg); break;
    case 'aktiviraj': aktivirajKarticu(+arg); break;
    case 'idi': wc?.loadURL(uAdresu(arg, !!kartice.get(aktivna)?.privatna)).catch(() => {}); wc?.focus(); break;
    case 'nazad': wc?.navigationHistory.goBack(); break;
    case 'napred': wc?.navigationHistory.goForward(); break;
    case 'osvezi': wc?.isLoading() ? wc.stop() : wc?.reload(); break;
    case 'pocetna': wc?.loadURL(pocetna()).catch(() => {}); break;
    case 'zum': arg === 0 ? (wc?.setZoomFactor(1), javi()) : zum(+arg > 0 ? .1 : -.1); break;
    case 'premesti': {   // prevlačenje kartica: arg = [id, naMestoId]
      const [id, na] = arg || []; if (!kartice.has(id) || !kartice.has(na) || id === na) break;
      const ids = [...kartice.keys()].filter(x => x !== id); ids.splice(ids.indexOf(na) + ([...kartice.keys()].indexOf(id) < [...kartice.keys()].indexOf(na) ? 1 : 0), 0, id);
      const kopija = new Map(kartice); kartice.clear(); for (const x of ids) kartice.set(x, kopija.get(x)); javi(); sacuvajSesiju(); break;
    }
    case 'precica': precica(arg || {}); break;
    case 'izvestaj': novaKartica(IMA_SCOUTVIA ? URL_APP + '/?izvestaj=1' : pocetna()); break;
    case 'analiziraj': analiziraj(wc); break;
    case 'meni': { const [x, y] = Array.isArray(arg) ? arg : [undefined, undefined]; Menu.buildFromTemplate(glavniMeni(wc)).popup({ window: win, x, y }); break; }
    case 'prevedi': { const [x, y] = Array.isArray(arg) ? arg : [undefined, undefined]; Menu.buildFromTemplate(prevodMeni(wc)).popup({ window: win, x, y }); break; }
  }
});

function napravi() {
  ucitajPod();
  win = new BrowserWindow({
    width: 1320, height: 880, minWidth: 520, minHeight: 420,
    title: 'Scoutvia', icon: path.join(__dirname, 'build', 'icon.png'), backgroundColor: '#0b2a5b',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0b2a5b', symbolColor: '#ffffff', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui.html'));
  win.on('resize', () => tren() && kartice.get(aktivna).view.setBounds(granice()));
  win.on('leave-full-screen', () => { if (puniEkran) { puniEkran = false; tren()?.exitFullscreen?.(); } kartice.get(aktivna)?.view.setBounds(granice()); });
  win.on('close', () => { clearTimeout(sesijaTajmer); try { fs.writeFileSync(SESIJA(), JSON.stringify(stanjeSesije())); } catch {} clearTimeout(istTajmer); try { fs.writeFileSync(IST(), JSON.stringify(ist().slice(0, 3000))); } catch {} });

  podesiSesiju(session.defaultSession);
  if (app.isPackaged) setTimeout(() => proveriAzuriranje(false), 15000);

  win.webContents.once('did-finish-load', () => {
    const s = ucitajSesiju();
    const pocetak = process.argv.slice(1).find(a => /^https?:\/\//i.test(a));
    if (s?.urls.length) { s.urls.forEach((u, i) => novaKartica(u, false)); aktivirajKarticu([...kartice.keys()][Math.min(Math.max(0, s.aktivna), kartice.size - 1)]); }
    if (pocetak) novaKartica(pocetak); else if (!kartice.size) novaKartica();
  });
}

app.on('second-instance', (e, argv) => {
  if (!win) return; if (win.isMinimized()) win.restore(); win.focus();
  const u = argv.find(a => /^https?:\/\//i.test(a)); if (u) novaKartica(u);
});
app.whenReady().then(napravi);
app.on('window-all-closed', () => app.quit());
app.on('web-contents-created', (e, wc) => wc.on('will-attach-webview', ev => ev.preventDefault()));

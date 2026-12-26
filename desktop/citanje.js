// Scoutvia režim čitanja: ostavlja samo naslov, tekst i slike članka. Ponovni poziv vraća original.
(() => {
  if (document.getElementById('sv-citanje')) { location.reload(); return 'original'; }
  const ocena = new Map();
  for (const p of document.querySelectorAll('p')) {
    const t = (p.innerText || '').trim();
    if (t.length < 60) continue;
    const r = p.parentElement, d = r && r.parentElement;
    if (r) ocena.set(r, (ocena.get(r) || 0) + t.length);
    if (d) ocena.set(d, (ocena.get(d) || 0) + t.length / 2);
  }
  let naj = null, max = 0;
  for (const [el, s] of ocena) if (s > max) { max = s; naj = el; }
  if (!naj || max < 500) return 'malo';
  const kopija = naj.cloneNode(true);
  kopija.querySelectorAll('script,style,noscript,iframe,form,nav,aside,button,input,select,textarea,svg,footer,header,[aria-hidden="true"],[class*="share"],[class*="social"],[class*="related"],[class*="comment"],[class*="newsletter"],[id*="comment"]')
    .forEach(e => e.remove());
  kopija.querySelectorAll('*').forEach(e => { for (const a of [...e.attributes]) if (!['href', 'src', 'alt', 'srcset'].includes(a.name)) e.removeAttribute(a.name); });
  kopija.querySelectorAll('img').forEach(i => { const s = i.getAttribute('data-src') || i.getAttribute('src'); if (!s || s.startsWith('data:')) i.remove(); });
  const h1 = document.querySelector('h1'), naslov = (h1 && h1.innerText.trim()) || document.title;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  document.querySelectorAll('link[rel="stylesheet"],style').forEach(e => e.remove());
  document.body.removeAttribute('class'); document.body.removeAttribute('style');
  document.body.innerHTML = `<style>
    html,body{background:#faf7f0!important;margin:0}
    #sv-citanje{max-width:720px;margin:0 auto;padding:28px 20px 60px;font:19px/1.75 Georgia,'Times New Roman',serif;color:#1d1d1f}
    #sv-citanje h1{font:800 30px/1.25 system-ui,sans-serif;margin:0 0 8px}
    #sv-citanje .sv-izvor{font:14px system-ui,sans-serif;color:#777;margin-bottom:26px;border-bottom:1px solid #e5dfd0;padding-bottom:14px}
    #sv-citanje img{max-width:100%;height:auto;border-radius:8px;margin:12px 0}
    #sv-citanje a{color:#1a5fb4}
    #sv-citanje h2,#sv-citanje h3{font-family:system-ui,sans-serif;line-height:1.3}
  </style><article id="sv-citanje"><h1>${esc(naslov)}</h1><div class="sv-izvor">📖 Režim čitanja · ${esc(location.hostname)}</div>${kopija.innerHTML}</article>`;
  scrollTo(0, 0);
  return 'ok';
})();

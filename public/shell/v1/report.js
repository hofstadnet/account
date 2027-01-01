// Fellespakken v1: «Meld fra». Knappen står nederst i menyen (shell.js) på alle delene og app.hofstad.net, og åpner et
// vindu over siden man står på. Personen skriver hva som er feil eller kan bli bedre, og siden følger med: adressen
// (uten spørrestreng), delen, skjermstørrelsen, lys eller mørk visning, en kort nettleserbeskrivelse og, hvis personen
// vil, et skjermbilde av det som vises. Skjermbildet tegnes i nettleseren fra siden (share.js paintNode), vises før
// sending og kan tas bort. Bilder fra andre adresser kan ikke leses av siden og blir grå felt. Elementer merket
// data-snap-skip (private stasjoner) er ikke med. Sendes til api/konto/meld, og bare Admin leser meldingene.
// Bygd med createElement og textContent (Trusted Types, ingen innebygd stil).

import { icon } from './icons.js';

export const KINDS = [['feil', 'Feil'], ['forslag', 'Forslag'], ['annet', 'Annet']];
export const MAX_TEXT = 4000;
const MAX_DATA = 1_400_000;

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Kort beskrivelse av nettleseren og systemet («Safari på iOS»), aldri hele nettleserstrengen. */
export function browserName(ua = globalThis.navigator?.userAgent || '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Ukjent nettleser';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} på ${os}` : b;
}

/** Adressen til siden uten spørrestreng (den kan ha søk eller annet personlig). */
export function pageUrl(loc = location) {
  const u = new URL(loc.href);
  u.search = '';
  return u.href;
}

export const viewOf = (w = innerWidth, hgt = innerHeight) => `${Math.round(w)}×${Math.round(hgt)}`;

// Kan lerretet leses etter at kilden er tegnet? Bilder fra andre adresser gjør lerretet ulesbart («tainted»).
function readable(src) {
  try {
    const p = document.createElement('canvas'); p.width = 1; p.height = 1;
    const g = p.getContext('2d');
    g.drawImage(src, 0, 0, 1, 1);
    g.getImageData(0, 0, 1, 1);
    return true;
  } catch { return false; }
}

const inView = (r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;

function placeholder(g, r) {
  g.save();
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface-3').trim() || '#1E2D38';
  g.fillRect(r.left, r.top, r.width, r.height);
  g.restore();
}

/**
 * Skjermbilde av det som vises nå (vinduet), som lerret. scale er punkter per CSS-punkt. Tegnes av siden selv, så
 * det kan se enklere ut enn skjermen (ingen kanter og skygger).
 */
export async function pageShot({ scale = Math.min(2, globalThis.devicePixelRatio || 1) } = {}) {
  const share = await import('./share.js');
  const cv = document.createElement('canvas');
  cv.width = Math.round(innerWidth * scale);
  cv.height = Math.round(innerHeight * scale);
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  const root = getComputedStyle(document.documentElement);
  const bg = getComputedStyle(document.body).backgroundColor;
  g.fillStyle = bg && !/rgba\([^)]*,\s*0\)$/.test(bg) && bg !== 'transparent' ? bg : (root.getPropertyValue('--bg').trim() || '#0B141B');
  g.fillRect(0, 0, innerWidth, innerHeight);
  const custom = async (gc, n) => {
    if (n.dataset?.snapSkip !== undefined || n.classList?.contains('hn-report')) return 'skip';
    if (n === document.body || n === document.documentElement) return false;
    const r = n.getBoundingClientRect();
    const pos = getComputedStyle(n).position;
    // Utenfor vinduet hoppes over, men ikke tomme bokser (de kan ha faste barn, som menyen) eller faste elementer
    if (r.width > 0 && r.height > 0 && !inView(r) && pos !== 'fixed' && pos !== 'sticky') return 'skip';
    if (n.classList?.contains('leaflet-container')) {
      try { const m = await share.paintMap(n); if (readable(m)) gc.drawImage(m, r.left, r.top, r.width, r.height); else placeholder(gc, r); } catch { placeholder(gc, r); }
      return true;
    }
    if (n instanceof HTMLCanvasElement || n instanceof HTMLVideoElement) {
      if (readable(n)) { try { gc.drawImage(n, r.left, r.top, r.width, r.height); } catch { placeholder(gc, r); } } else placeholder(gc, r);
      return true;
    }
    if (n instanceof HTMLImageElement) {
      if (n.complete && n.naturalWidth && readable(n)) { try { gc.drawImage(n, r.left, r.top, r.width, r.height); } catch { placeholder(gc, r); } } else placeholder(gc, r);
      return true;
    }
    if ((n instanceof HTMLInputElement && !['password', 'hidden', 'checkbox', 'radio', 'file'].includes(n.type)) || n instanceof HTMLTextAreaElement) {
      const cs = getComputedStyle(n);
      gc.save();
      gc.fillStyle = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : 'transparent';
      gc.fillRect(r.left, r.top, r.width, r.height);
      gc.strokeStyle = cs.borderTopColor; gc.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
      gc.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; gc.fillStyle = n.value ? cs.color : 'gray'; gc.textBaseline = 'middle';
      gc.fillText((n.value || n.placeholder || '').slice(0, 200), r.left + (parseFloat(cs.paddingLeft) || 6), r.top + Math.min(r.height, 40) / 2, r.width - 12);
      gc.restore();
      return true;
    }
    return false;
  };
  // Uten skriftene bakt inn i hver SVG (ikonene har ingen tekst, og det går mye raskere); teksten i HTML får sidens skrift
  await share.paintNode(g, document.body, { x: 0, y: 0 }, { custom });
  return cv;
}

/** Lerretet som data-adresse (JPEG), mindre til det får plass. */
export function shotData(cv, max = MAX_DATA) {
  let src = cv;
  for (let i = 0; i < 5; i++) {
    const url = src.toDataURL('image/jpeg', 0.8 - i * 0.08);
    if (url.length <= max) return url;
    const s = document.createElement('canvas');
    s.width = Math.round(src.width * 0.75); s.height = Math.round(src.height * 0.75);
    s.getContext('2d').drawImage(src, 0, 0, s.width, s.height);
    src = s;
  }
  return null;
}

let dlg = null;

/**
 * Åpner «Meld fra». root er roten til delen (eller app), der api/konto/meld ligger, part delens id, me svaret fra Konto.
 * text er en valgfri begynnelse på meldingen, som delen fyller inn (f.eks. «Sollifjellet: »), og kind typen.
 * Gir false når nettleseren ikke har dialog.
 */
export async function openReport({ root, part = '', me = null, text = '', kind = '' }) {
  if (typeof HTMLDialogElement === 'undefined') return false;
  if (dlg?.open) return true;
  // Skjermbildet tas før vinduet kommer, av det personen så
  const shot = pageShot().catch(() => null);
  dlg?.remove();
  dlg = build({ root: new URL(root, location.href), part, me, shot, text: String(text || '').slice(0, 200), kind: KINDS.some(([k]) => k === kind) ? kind : 'feil' });
  document.body.append(dlg);
  dlg.showModal();
  const ta = dlg.querySelector('textarea');
  ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  return true;
}

function build({ root, part, me, shot, text = '', kind: start = 'feil' }) {
  const d = h('dialog', 'hn-report');
  d.dataset.snapSkip = '';
  d.setAttribute('aria-labelledby', 'hn-report-h');
  const f = h('form', 'hn-report-f');
  f.method = 'dialog';
  const head = h('div', 'hn-report-head');
  const title = h('h2', null, 'Meld fra'); title.id = 'hn-report-h';
  const x = h('button', 'hn-report-x'); x.type = 'button'; x.setAttribute('aria-label', 'Lukk'); x.title = 'Lukk (Esc)';
  x.append(icon('lukk'));
  head.append(title, x);
  const lead = h('p', 'hn-report-lead', 'Skriv hva som er feil eller kan bli bedre. Siden du står på følger med.');

  let kind = start;
  const seg = h('div', 'seg hn-report-kind');
  seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Hva gjelder det?');
  for (const [id, label] of KINDS) {
    const b = h('button', null, label); b.type = 'button'; b.dataset.kind = id;
    b.setAttribute('aria-pressed', String(id === kind));
    b.addEventListener('click', () => { kind = id; seg.querySelectorAll('button').forEach((y) => y.setAttribute('aria-pressed', String(y.dataset.kind === id))); });
    seg.append(b);
  }
  const lbl = h('label', 'hn-report-l', 'Hva skjedde, og hva ventet du?');
  const ta = h('textarea', 'hn-report-t');
  ta.id = 'hn-report-t'; lbl.htmlFor = ta.id; ta.rows = 5; ta.maxLength = MAX_TEXT; ta.required = true;
  ta.placeholder = 'For eksempel: Trykket Lagre på turen, men ingenting skjedde.';
  ta.value = text;

  // Skjermbildet: vises før sending og kan tas bort
  const shotBox = h('div', 'hn-report-shot');
  const chk = h('input'); chk.type = 'checkbox'; chk.id = 'hn-report-c'; chk.checked = true;
  const cl = h('label', 'hn-report-cl'); cl.htmlFor = chk.id; cl.append(chk, document.createTextNode(' Ta med skjermbilde av siden'));
  const prev = h('div', 'hn-report-prev'); prev.append(h('span', 'hn-report-wait', 'Lager skjermbilde …'));
  const warn = h('p', 'hn-report-note', 'Bildet viser det du ser nå, også navn og turer til andre. Ta det bort hvis det ikke skal sendes.');
  shotBox.append(cl, prev, warn);
  let canvas = null;
  shot.then((cv) => {
    if (!cv) { prev.replaceChildren(h('span', 'hn-report-wait', 'Skjermbildet kunne ikke lages. Meldingen sendes uten.')); chk.checked = false; chk.disabled = true; return; }
    canvas = cv; cv.className = 'hn-report-img'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Skjermbilde av siden');
    prev.replaceChildren(cv);
  });
  chk.addEventListener('change', () => { prev.hidden = !chk.checked; warn.hidden = !chk.checked; });

  // Det som følger med, så personen vet hva som sendes
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const url = pageUrl();
  const info = h('details', 'hn-fold hn-report-info');
  info.append(h('summary', null, 'Dette sendes med'));
  const dl = h('dl');
  const row = (k, v) => dl.append(h('dt', null, k), h('dd', null, v));
  row('Fra', me?.name ? `${me.name} (kontoen din)` : 'Kontoen din');
  row('Siden', url);
  row('Skjerm', `${viewOf()} punkter, ${theme === 'light' ? 'lys' : 'mørk'} visning`);
  row('Nettleser', browserName());
  const priv = h('p', 'hn-report-note', 'Bare administratorene leser meldingene. Skjermbildet slettes etter 90 dager, meldingen etter ett år. ');
  const pl = h('a', null, 'Personvern'); pl.href = 'https://app.hofstad.net/personvern/#felles'; pl.target = '_blank'; pl.rel = 'noopener';
  priv.append(pl);
  info.append(dl, priv);

  const status = h('p', 'hn-report-status'); status.setAttribute('role', 'status');
  const acts = h('div', 'hn-report-acts');
  const send = h('button', 'hn-btn primary', 'Send'); send.type = 'submit';
  const cancel = h('button', 'hn-btn', 'Avbryt'); cancel.type = 'button';
  acts.append(send, cancel);
  f.append(head, lead, seg, lbl, ta, shotBox, info, status, acts);
  d.append(f);

  const close = () => d.close();
  x.addEventListener('click', close);
  cancel.addEventListener('click', close);
  d.addEventListener('close', () => d.remove());
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) { status.textContent = 'Skriv hva som er feil eller kan bli bedre.'; ta.focus(); return; }
    send.disabled = true;
    status.textContent = 'Sender …';
    let image = null;
    if (chk.checked) { await shot; if (canvas) image = shotData(canvas); }
    try {
      const r = await fetch(new URL('api/konto/meld', root), {
        method: 'POST', credentials: 'same-origin', redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ kind, text, url, part, view: viewOf(), browser: browserName(), theme, image }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok || !b.ok) throw new Error(b.error || (r.status === 0 || r.status === 401 ? 'Du må være logget inn' : `feil ${r.status}`));
      const done = h('div', 'hn-report-done');
      const ok = h('button', 'hn-btn primary', 'Lukk'); ok.type = 'button'; ok.addEventListener('click', close);
      done.append(h('h2', null, 'Takk!'), h('p', null, 'Meldingen er sendt. Den blir lest og fulgt opp.'), ok);
      f.replaceChildren(done);
      ok.focus();
    } catch (err) {
      send.disabled = false;
      status.textContent = `Meldingen ble ikke sendt: ${err?.message || 'ukjent feil'}. Prøv igjen.`;
    }
  });
  return d;
}

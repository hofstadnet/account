// Fellespakken v1: søket i «Felles». Et vindu over siden man står på, i alle delene under app.hofstad.net, med treff fra
// delene personen har. Hver del svarer på <del>/api/produkt/v1/sok?q= (docs/produkt.md i hofstadnet/app). Lastes først
// når noen åpner søket. Bygd med textContent og createElement (Trusted Types, ingen innebygd stil).
import { icon, logo } from './icons.js';

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** Adressen til et treff: bare relative adresser inne i delen, ingen protokoll, ingen // og ingen vei ut av delen. */
export function hitHref(appRoot, part, href) {
  const s = str(href, 300);
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('/') || s.startsWith('\\') || s.split(/[/?#]/).includes('..')) return '';
  return new URL(`${part}/${s}`, appRoot).href;
}

/** Slår sammen treffene, i delenes rekkefølge, høyst 8 per del og 20 i alt. */
export function mergeHits(appRoot, lists) {
  const out = [];
  for (const { part, name, body } of lists) {
    if (!body || body.v !== 1 || !Array.isArray(body.hits)) continue;
    for (const x of body.hits.slice(0, 8)) {
      const href = hitHref(appRoot, part, x?.href);
      const label = str(x?.label, 80);
      if (href && label) out.push({ part, name, label, sub: str(x.sub, 100), href });
    }
  }
  return out.slice(0, 20);
}

/** Teksten under søkefeltet: tom med treff, ellers ingen treff, og hvilke deler som ikke svarte (ikke det samme som ingen treff). */
export function searchMessage(q, hits, lists) {
  const failed = lists.filter((l) => !l.body).map((l) => l.name || l.part);
  const miss = failed.length ? ` ${failed.join(' og ')} svarte ikke nå, prøv igjen om litt.` : '';
  if (hits.length) return miss.trim();
  if (failed.length && failed.length === lists.length) return `Søket svarer ikke nå. Prøv igjen om litt.`;
  return `Ingen treff på «${q}».${miss}`;
}

async function getJson(url, ms = 2500) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { credentials: 'same-origin', redirect: 'manual', signal: ctl.signal, headers: { Accept: 'application/json' } });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

let dlg = null;
let ctx = { appRoot: null, parts: [] };
let seq = 0;

async function run(q) {
  const n = ++seq;
  const msg = dlg.querySelector('.hn-sok-msg');
  const list = dlg.querySelector('.hn-sok-hits');
  if (q.length < 2) { list.replaceChildren(); msg.textContent = 'Skriv minst to tegn. Søket går i alle delene du har.'; return; }
  msg.textContent = 'Søker …';
  const lists = await Promise.all(ctx.parts.map(async (p) => ({ part: p.id, name: p.name,
    body: await getJson(new URL(`${p.id}/api/produkt/v1/sok?q=${encodeURIComponent(q)}`, ctx.appRoot)) })));
  if (n !== seq || !dlg) return;
  const hits = mergeHits(ctx.appRoot, lists);
  list.replaceChildren(...hits.map((x) => {
    const li = h('li');
    const a = h('a', 'hn-sok-a');
    a.href = x.href;
    const t = h('span', 'hn-sok-t');
    t.append(h('strong', null, x.label), h('span', null, [x.sub, x.name].filter(Boolean).join(' · ')));
    a.append(logo(x.part), t);
    li.append(a);
    return li;
  }));
  msg.textContent = searchMessage(q, hits, lists);
}

function build() {
  const d = h('dialog', 'hn-sok');
  d.setAttribute('aria-label', 'Søk i alle delene');
  const f = h('form', 'hn-sok-f');
  f.setAttribute('role', 'search');
  const i = h('input');
  i.type = 'search'; i.name = 'q'; i.placeholder = 'Sted, stasjon, tur eller pilot'; i.autocomplete = 'off';
  i.maxLength = 100; i.setAttribute('aria-label', 'Søk i alle delene'); i.setAttribute('enterkeyhint', 'search');
  const x = h('button', 'hn-sok-x'); x.type = 'button'; x.setAttribute('aria-label', 'Lukk søket'); x.title = 'Lukk (Esc)';
  x.append(icon('lukk'));
  f.append(icon('sok'), i, x);
  const msg = h('p', 'hn-sok-msg'); msg.setAttribute('aria-live', 'polite');
  const list = h('ul', 'hn-sok-hits');
  d.append(f, msg, list);
  let t;
  i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => run(i.value.trim()), 200); });
  f.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); run(i.value.trim()); });
  x.addEventListener('click', () => d.close());
  // Klikk utenfor vinduet (på bakgrunnen) lukker, og valg av et treff lukker før man går dit (også hash i samme del)
  d.addEventListener('click', (e) => { if (e.target.closest?.('a[href]')) d.close(); });
  // Trykk utenfor: målt mot rammen til vinduet, siden nettlesere sender trykk på bakgrunnen til ulike elementer (dialogen
  // eller html). Både ned og opp må være utenfor, så et dra fra feltet ikke lukker.
  const outside = (e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  let downOut = false;
  document.addEventListener('pointerdown', (e) => { downOut = d.open && outside(e); }, true);
  document.addEventListener('pointerup', (e) => { if (downOut && d.open && outside(e)) d.close(); downOut = false; }, true);
  // Piltastene flytter mellom feltet og treffene
  d.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = [...list.querySelectorAll('a')];
    if (!links.length) return;
    const at = links.indexOf(document.activeElement);
    let next;
    if (e.key === 'ArrowDown') next = at < 0 ? links[0] : links[Math.min(at + 1, links.length - 1)];
    else next = at <= 0 ? i : links[at - 1];
    e.preventDefault();
    next.focus();
  });
  document.body.append(d);
  return d;
}

/**
 * Åpner søket over siden. appRoot er roten på app (der /<del>/ ligger), parts delene personen har ({ id, name }), og
 * q en tekst å starte med. Gir false når nettleseren ikke har dialog, så kalleren kan gå til søkesiden i stedet.
 */
export function openSearch({ appRoot, parts, q = '' }) {
  if (typeof HTMLDialogElement === 'undefined') return false;
  ctx = { appRoot: new URL(appRoot), parts: Array.isArray(parts) ? parts : [] };
  if (!dlg || !dlg.isConnected) dlg = build();
  const i = dlg.querySelector('input');
  if (q) i.value = str(q, 100);
  if (!dlg.open) dlg.showModal();
  i.focus();
  i.select();
  run(i.value.trim());
  return true;
}

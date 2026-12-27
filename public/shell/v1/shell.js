// Fellespakken v1: toppfeltet og menyen for Flylogg, Været, Status og app.hofstad.net. Samme kode overalt, lastet fra
// siden selv som konto/shell/v1/shell.js. Bygd med textContent og createElement (Trusted Types, ingen innebygd stil).
//
//   <header data-hn-top></header> … <nav data-hn-nav></nav>
//   import { mountShell } from './konto/shell/v1/shell.js';
//   mountShell({ part: 'status', items: [{ id, label, href, primary }], health: async () => 'ok' });
//
// - part: delens id (vaeret, flylogg, status), eller null på app.hofstad.net (app: true).
// - items: delens egne menypunkter (som svaret på api/produkt/v1/meny). href er relativ til delens rot. Høyst 8,
//   og høyst ett med primary (pluss-knappen i bunnmenyen).
// - parts (bare app): [{ id, name, items }] fra menysvarene til delene. En del uten punkter vises ikke.
// - health: valgfri funksjon som gir 'ok', 'degraded' eller 'down' for driftsprikken. Uten den vises ingen prikk.
// - search (bare app): søkefeltet, som går til sok?q=.
// Toppfeltet viser bare delene personen har tilgang til (svaret fra api/konto/me). Svarer ikke Konto, vises bare den
// delen man står i, og ingen nivåmerke. Temaknappen har data-theme-toggle, så theme.js på siden gjør selve byttet.
import { icon, logo, ICONS } from './icons.js';
import { levelBadge } from '../badges.js';

export const PARTS = [
  { id: 'vaeret', name: 'Været', host: 'wx.hofstad.net' },
  { id: 'flylogg', name: 'Flylogg', host: 'flights.hofstad.net' },
  { id: 'status', name: 'Status', host: 'status.hofstad.net' },
];
export const APP = 'https://app.hofstad.net/';
const HEALTH = { ok: 'Alt virker', degraded: 'Noe virker ikke som det skal', down: 'Nede' };

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function link(href, cls, ...kids) { const a = h('a', cls); a.href = href; a.append(...kids); return a; }

/** Delens rot: der shell.js ligger, to nivåer opp fra konto/shell/v1/. */
export function rootOf(moduleUrl) { return new URL('../../../', moduleUrl); }

/** Adressen til en del: på app under /<id>/, ellers delens egen vert. */
export function partHref(id, { app, root }) {
  const p = PARTS.find((x) => x.id === id);
  if (!p) return null;
  return app ? new URL(`${id}/`, root).href : `https://${p.host}/`;
}

/** Hvilke deler som skal vises: de personen har (me.sites), og alltid den man står i. */
export function visibleParts(me, current) {
  const has = new Set(Array.isArray(me?.sites) ? me.sites : []);
  return PARTS.filter((p) => has.has(p.id) || p.id === current);
}

/** Menypunktene, rensket: kjente felt, relative adresser, høyst 8 og høyst én primary. */
export function cleanItems(items) {
  const out = [];
  let primary = false;
  for (const it of Array.isArray(items) ? items : []) {
    if (out.length >= 8) break;
    if (!it || typeof it.label !== 'string' || typeof it.href !== 'string' || !it.label.trim()) continue;
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(it.href)) continue; // bare relative adresser
    const p = it.primary === true && !primary;
    if (p) primary = true;
    out.push({ id: String(it.id || it.href).slice(0, 40), label: it.label.trim().slice(0, 40), href: it.href, primary: p, ico: ICONS.includes(it.icon) ? it.icon : null });
  }
  return out;
}

function isActive(href) {
  const u = new URL(href, location.href);
  if (u.origin !== location.origin) return false;
  if (u.hash) return u.pathname === location.pathname && u.hash === (location.hash || '#/');
  return u.pathname === location.pathname;
}

async function loadMe(root) {
  try {
    const r = await fetch(new URL('api/konto/me', root), { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const me = await r.json();
    return me?.ok ? me : null;
  } catch { return null; }
}

function topbar(el, { part, app, root, appRoot, me, search, health }) {
  const cur = PARTS.find((p) => p.id === part);
  const bar = h('div', 'hn-top-in');
  // Merket: på app.hofstad.net (skallet eller en del under det) Hofstad.NET-merket til forsiden på app, ellers delens
  // logo og navn til delens forside
  const onApp = !!appRoot;
  const brand = onApp ? link(appRoot.href, 'hn-brand', icon('hofstadnet')) : link(new URL('./', root).href, 'hn-brand', cur ? logo(cur.id) : icon('hofstadnet'));
  brand.setAttribute('aria-label', onApp ? 'Hofstad.NET, I dag' : `${cur?.name || 'Hofstad.NET'}, forsiden`);
  brand.append(h('span', 'hn-brand-t', onApp ? 'Hofstad.NET' : cur?.name || 'Hofstad.NET'));
  bar.append(brand);
  // Bytteren mellom delene. På app vises alltid alle (de har åpne forsider), ellers de personen har.
  const parts = onApp ? PARTS : visibleParts(me, part);
  if (parts.length > 1 || onApp) {
    const sw = h('nav', 'hn-switch');
    sw.setAttribute('aria-label', 'Delene');
    for (const p of parts) {
      const a = link(onApp ? partHref(p.id, { app: true, root: appRoot }) : partHref(p.id, { app: false, root }), 'hn-switch-a', logo(p.id), h('span', null, p.name));
      if (p.id === part) a.setAttribute('aria-current', 'page');
      sw.append(a);
    }
    bar.append(sw);
  }
  bar.append(h('span', 'hn-grow'));
  if (search && onApp) {
    const f = h('form', 'hn-search');
    f.action = new URL('sok', appRoot).pathname; f.method = 'get'; f.setAttribute('role', 'search');
    const i = h('input'); i.type = 'search'; i.name = 'q'; i.placeholder = 'Søk i sted, stasjon, tur'; i.minLength = 2; i.setAttribute('aria-label', 'Søk');
    f.append(icon('sok'), i);
    bar.append(f);
  }
  const dot = h('span', 'hn-dot'); dot.hidden = true;
  bar.append(dot);
  if (typeof health === 'function') {
    Promise.resolve().then(health).then((s) => {
      if (!HEALTH[s]) return;
      dot.className = `hn-dot hn-dot-${s}`; dot.title = HEALTH[s]; dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', `Drift: ${HEALTH[s]}`); dot.hidden = false;
    }).catch(() => {});
  }
  if (me?.level) {
    const a = link(new URL('konto/', root).pathname, 'hn-konto', levelBadge(me.level.id, me.level.name));
    a.title = `Konto: ${me.name || ''} (${me.level.name})`.replace(' ()', '');
    bar.append(a);
  }
  const t = h('button', 'hn-round hn-theme'); t.type = 'button'; t.setAttribute('data-theme-toggle', ''); t.setAttribute('role', 'switch');
  t.setAttribute('aria-checked', String(document.documentElement.dataset.theme !== 'light'));
  t.setAttribute('aria-label', 'Bytt mellom lys og mørk visning');
  t.append(icon('sol', { cls: 'hn-i-sun' }), icon('maane', { cls: 'hn-i-moon' }));
  bar.append(t);
  if (me) {
    const k = link(new URL('konto/', root).pathname, 'hn-round', icon('konto'));
    k.setAttribute('aria-label', 'Konto');
    bar.append(k);
  }
  el.classList.add('hn-top');
  el.replaceChildren(bar);
}

function navItems({ part, app, root, items, parts }) {
  if (!app) return { groups: [{ id: part, name: PARTS.find((p) => p.id === part)?.name || '', items: items.map((i) => ({ ...i, url: new URL(i.href, root).href })) }] };
  return {
    groups: (parts || []).map((p) => ({ id: p.id, name: p.name, items: cleanItems(p.items).map((i) => ({ ...i, url: new URL(i.href, new URL(`${p.id}/`, root)).href })) }))
      .filter((g) => g.items.length && PARTS.some((x) => x.id === g.id)),
  };
}

function navLink(i, cls) {
  const a = link(i.url, cls, h('span', null, i.label));
  if (isActive(i.url)) a.setAttribute('aria-current', 'page');
  return a;
}

function nav(el, opts) {
  const { app, root, part, appRoot } = opts;
  const underApp = !app && !!appRoot;
  const { groups } = navItems(opts);
  const side = h('div', 'hn-side');
  if (app || underApp) side.append(link((appRoot || root).href, 'hn-side-a', icon('idag'), h('span', null, 'I dag')));
  for (const g of groups) {
    const sec = h('div', 'hn-side-g');
    if (app) sec.append(h('div', 'hn-side-h', g.name));
    for (const i of g.items) sec.append(navLink(i, 'hn-side-a'));
    side.append(sec);
  }
  if (!app && !underApp) {
    const p = PARTS.find((x) => x.id === part);
    if (p) side.append(link(`${APP}${p.id}/`, 'hn-side-a hn-side-app', icon('hofstadnet'), h('span', null, 'Åpne i Hofstad.NET')));
  }
  // Bunnmenyen på mobil: fire faste plasser og pluss i midten, resten under Mer
  const all = groups.flatMap((g) => g.items);
  const primary = all.find((i) => i.primary);
  const rest = all.filter((i) => i !== primary);
  const bottom = h('div', 'hn-bottom');
  const slots = [];
  if (app) {
    slots.push({ label: 'I dag', url: root.href, ico: 'idag' });
    for (const g of groups.slice(0, 2)) slots.push({ label: g.name, url: g.items[0].url, ico: g.id });
  } else if (underApp) {
    slots.push({ label: 'I dag', url: appRoot.href, ico: 'idag' });
    for (const i of rest.slice(0, 1)) slots.push(i);
  } else {
    for (const i of rest.slice(0, 2)) slots.push(i);
  }
  const more = app ? rest : rest.slice(underApp ? 1 : 2);
  const add = (s) => { const a = link(s.url, 'hn-bottom-a', icon(s.ico || 'pil'), h('span', null, s.label)); if (isActive(s.url)) a.setAttribute('aria-current', 'page'); bottom.append(a); };
  slots.slice(0, 2).forEach(add);
  if (primary) { const a = link(primary.url, 'hn-bottom-plus', icon('pluss')); a.setAttribute('aria-label', primary.label); bottom.append(a); }
  slots.slice(2).forEach(add);
  const sheet = h('div', 'hn-sheet'); sheet.hidden = true; sheet.id = 'hn-sheet';
  if (app) {
    for (const g of groups) {
      const gi = g.items.filter((i) => more.includes(i));
      if (!gi.length) continue;
      sheet.append(h('div', 'hn-sheet-h', g.name));
      for (const i of gi) sheet.append(navLink(i, 'hn-sheet-a'));
    }
  } else for (const i of more) sheet.append(navLink(i, 'hn-sheet-a'));
  if (underApp) {
    // Bytteren finnes ikke på mobil, så delene står her
    sheet.append(h('div', 'hn-sheet-h', 'Delene'));
    for (const p of PARTS) sheet.append(link(partHref(p.id, { app: true, root: appRoot }), 'hn-sheet-a', h('span', null, p.name)));
  }
  else if (!app && part) sheet.append(link(`${APP}${part}/`, 'hn-sheet-a', h('span', null, 'Åpne i Hofstad.NET')));
  const m = h('button', 'hn-bottom-a'); m.type = 'button'; m.setAttribute('aria-expanded', 'false'); m.setAttribute('aria-controls', 'hn-sheet');
  m.append(icon('mer'), h('span', null, 'Mer'));
  m.addEventListener('click', () => { sheet.hidden = !sheet.hidden; m.setAttribute('aria-expanded', String(!sheet.hidden)); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { sheet.hidden = true; m.setAttribute('aria-expanded', 'false'); m.focus(); } });
  if (sheet.childElementCount) bottom.append(m);
  el.classList.add('hn-nav');
  el.setAttribute('aria-label', 'Meny');
  el.replaceChildren(side, bottom, sheet);
}

let shellListening = false;

/** Står siden under app.hofstad.net (eller app.<noe> lokalt og i prøver)? */
export function onAppHost(loc) { return /^app\./.test(loc?.hostname || ''); }

/** Bygger toppfeltet og menyen. Gir { me } når Konto har svart. */
export async function mountShell(opts = {}) {
  const root = opts.root ? new URL(opts.root, location.href) : rootOf(import.meta.url);
  const app = opts.app === true;
  const part = app ? null : opts.part;
  const items = cleanItems(opts.items);
  const top = document.querySelector('[data-hn-top]');
  const navEl = document.querySelector('[data-hn-nav]');
  // På app.hofstad.net: roten til skallet, både i skallet selv og når en del står under /<del>/
  const appRoot = app ? root : onAppHost(location) ? new URL('/', location.origin) : null;
  const base = { part, app, root, appRoot, items, parts: opts.parts, search: opts.search === true, health: opts.health };
  // Først uten Konto, så siden har toppfelt med en gang. Så på nytt når svaret kommer.
  if (top) topbar(top, { ...base, me: null });
  if (navEl) nav(navEl, base);
  document.body.classList.add('hn-shell');
  if (!shellListening) {
    shellListening = true;
    const sync = () => document.querySelectorAll('.hn-nav a[href]').forEach((a) => { if (isActive(a.href)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
  }
  const me = await loadMe(root);
  if (top && me) topbar(top, { ...base, me });
  return { me };
}

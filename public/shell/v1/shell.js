// Fellespakken v1: toppfeltet og menyen for Flylogg, Været, Status og app.hofstad.net. Samme kode overalt, lastet fra
// siden selv som konto/shell/v1/shell.js. Bygd med textContent og createElement (Trusted Types, ingen innebygd stil).
//
//   <header data-hn-top></header> … <nav data-hn-nav></nav>
//   import { mountShell } from './konto/shell/v1/shell.js';
//   mountShell({ part: 'status', items: [{ id, label, href, primary }], health: async () => 'ok' });
//
// - part: delens id (vaeret, flylogg, status), eller null på app.hofstad.net (app: true).
// - items: delens egne menypunkter (som svaret på api/produkt/v1/meny): { id, label, href, icon, group, primary }.
//   href er relativ til delens rot. Høyst 14, høyst ett med primary (egen knapp i menyen, pluss i bunnmenyen).
//   group er overskriften punktet står under; punkter uten group står øverst uten overskrift.
// - health: valgfri funksjon som gir 'ok', 'degraded' eller 'down' for driftsprikken. Uten den vises ingen prikk.
// - search: ikke i bruk lenger. Søk står i «Felles» under app og åpner søket over siden man står på (search.js).
// Toppfeltet viser bare delene personen har tilgang til (svaret fra api/konto/me). Svarer ikke Konto, vises bare den
// delen man står i, og ingen nivåmerke. Temaknappen har data-theme-toggle, så theme.js på siden gjør selve byttet.
import { icon, logo, ICONS } from './icons.js';
import { levelBadge } from '../badges.js';
import { guardLogout } from './local.js';

export const PARTS = [
  { id: 'vaeret', name: 'Været', host: 'wx.hofstad.net' },
  { id: 'flylogg', name: 'Flylogg', host: 'flights.hofstad.net' },
  { id: 'status', name: 'Status', host: 'status.hofstad.net' },
  // Kunnskap har ingen egen adresse og finnes bare på den samlede siden
  { id: 'kunnskap', name: 'Kunnskap', host: null },
];
export const APP = 'https://app.hofstad.net/';
const HEALTH = { ok: 'Alt virker', degraded: 'Noe virker ikke som det skal', down: 'Nede' };

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function link(href, cls, ...kids) { const a = h('a', cls); a.href = href; a.append(...kids); return a; }

/** Delens rot: der shell.js ligger, to nivåer opp fra konto/shell/v1/. */
export function rootOf(moduleUrl) { return new URL('../../../', moduleUrl); }

/** Adressen til en del: alltid under /<id>/ på den samlede siden, også fra en gammel adresse (status.hofstad.net,
 *  flights.hofstad.net, wx.hofstad.net). root er roten til app (lokalt og i prøver), ellers app.hofstad.net. */
export function partHref(id, { app, root }) {
  const p = PARTS.find((x) => x.id === id);
  if (!p) return null;
  return new URL(`${id}/`, app ? root : APP).href;
}

/** Forsiden på den samlede siden: roten til app når man står der, ellers app.hofstad.net. */
export function homeOf(appRoot) { return appRoot ? appRoot.href : APP; }

/** Hvilke deler som skal vises: de personen har (me.sites), og alltid den man står i. */
export function visibleParts(me, current) {
  const has = new Set(Array.isArray(me?.sites) ? me.sites : []);
  return PARTS.filter((p) => has.has(p.id) || p.id === current);
}

/** Menypunktene, rensket: kjente felt, relative adresser, høyst 14 og høyst én primary. group er en kort overskrift
 *  (tekst, eller { label } som Flylogg sender), høyst 30 tegn. */
export const MAX_ITEMS = 14;
export function cleanItems(items) {
  const out = [];
  let primary = false;
  for (const it of Array.isArray(items) ? items : []) {
    if (out.length >= MAX_ITEMS) break;
    if (!it || typeof it.label !== 'string' || typeof it.href !== 'string' || !it.label.trim()) continue;
    // Bare relative adresser: ingen skjema, ingen // eller \, og ingen mellomrom eller kontrolltegn (som URL fjerner)
    if (/^[a-z][a-z0-9+.-]*:|^\/\/|[\\\u0000-\u0020\u007f]/i.test(it.href)) continue;
    const p = it.primary === true && !primary;
    if (p) primary = true;
    const g = typeof it.group === 'string' ? it.group : typeof it.group?.label === 'string' ? it.group.label : '';
    out.push({ id: String(it.id || it.href).slice(0, 40), label: it.label.trim().slice(0, 40), href: it.href, primary: p,
      // icon fra delen, ico når punktene kommer tilbake fra minnet i fanen (hn.del), så ikonene er de samme
      ico: ICONS.includes(it.icon ?? it.ico) ? (it.icon ?? it.ico) : null, group: g.trim().slice(0, 30) || null, tab: it.tab === true });
  }
  return out;
}

/** Punktene samlet i grupper i den rekkefølgen de kom. Punkter uten gruppe står først, uten overskrift. */
export function groupItems(items) {
  const out = [];
  for (const i of items) {
    let g = out.find((x) => x.name === i.group);
    if (!g) { g = { name: i.group, items: [] }; if (i.group) out.push(g); else out.unshift(g); }
    g.items.push(i);
  }
  return out;
}

function isActive(href) {
  const u = new URL(href, location.href);
  if (u.origin !== location.origin) return false;
  if (u.hash) return u.pathname === location.pathname && u.hash === (location.hash || '#/');
  return u.pathname === location.pathname;
}

// Hintet hn_innlogget=1 (settes av sidene og her når Konto kjenner personen, sso.js i delene) sier at man trolig er
// innlogget. Mens svaret fra Konto er på vei, tegnes da menyen som for en innlogget, uten «Logg inn» og «Ikke innlogget»,
// så et sidebytte ikke ser ut som innloggingssiden. Hintet gir aldri tilgang: serveren sjekker alltid selv.
// Siste svar huskes i fanen (sessionStorage, bare navn, nivå og deler) og brukes bare så lenge hintet står, så menyen
// tegnes ferdig med en gang. Svarer Konto noe annet, tegnes det som før.
const HINT = 'hn_innlogget';
const ME_KEY = 'hn.me';
export function hinted(cookie = globalThis.document?.cookie) { return String(cookie || '').split(/;\s*/).includes(`${HINT}=1`); }
function setHint() {
  let c = `${HINT}=1; Path=/; Max-Age=86400; SameSite=Lax`;
  if (location.protocol === 'https:') c += '; Secure';
  const d = cookieDomain();
  if (d) c += `; Domain=${d}`;
  document.cookie = c;
}
/** Det som huskes om personen i fanen: bare det menyen trenger. */
export function slimMe(me) {
  if (!me?.ok) return null;
  const level = me.level && typeof me.level.id === 'string' ? { id: me.level.id, name: String(me.level.name || '') } : null;
  return { ok: true, name: typeof me.name === 'string' ? me.name : '', level, admin: me.admin === true,
    sites: Array.isArray(me.sites) ? me.sites.filter((s) => typeof s === 'string') : [],
    ...(me.admin === true && Number.isInteger(me.reports) && me.reports > 0 ? { reports: Math.min(me.reports, 999) } : {}) };
}
function cachedMe() {
  if (!hinted()) return null;
  try { return slimMe(JSON.parse(sessionStorage.getItem(ME_KEY))); } catch { return null; }
}
function rememberMe(me) {
  try { if (me) sessionStorage.setItem(ME_KEY, JSON.stringify(slimMe(me))); else sessionStorage.removeItem(ME_KEY); } catch { /* lagring av */ }
}

// Delen man sist var i under app huskes i fanen (sessionStorage hn.del: delens id, rot og menypunktene, ingenting om
// personen), så «I dag» og Søk viser menyen til den delen, og man kommer rett tilbake. En ny fane starter uten.
const PART_KEY = 'hn.del';
export function rememberPart(part, root, items, store = globalThis.sessionStorage) {
  try { store?.setItem(PART_KEY, JSON.stringify({ id: part, root: root.href, items })); } catch { /* lagring av */ }
}
export function lastPart(appRoot, store = globalThis.sessionStorage) {
  try {
    const v = JSON.parse(store?.getItem(PART_KEY));
    if (!PARTS.some((p) => p.id === v?.id)) return null;
    const root = new URL(v.root);
    // Bare en del under samme app-rot, og bare punkter som ser ut som menyen (cleanItems)
    if (root.origin !== appRoot.origin || !root.pathname.startsWith(appRoot.pathname)) return null;
    const items = cleanItems(v.items);
    return items.length ? { id: v.id, root, items } : null;
  } catch { return null; }
}

// Svaret om personen: { me, known }. known er false når innloggingen er ukjent (feil, for mange kall, tidsavbrudd), og
// da tegnes ikke «Logg inn» på nytt over en side som allerede viser innhold. 401, 403 og videresending til innloggingen
// er kjente svar: ikke innlogget, eller uten tilgang.
async function loadMe(root) {
  try {
    const r = await fetch(new URL('api/konto/me', root), { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' } });
    if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403) return { me: null, known: true };
    if (!r.ok) return { me: null, known: false };
    const me = await r.json();
    return me?.ok ? { me, known: true } : { me: null, known: false };
  } catch { return { me: null, known: false }; }
}
/** Svaret siden selv har hentet (opts.me), i samme form som loadMe. Siden og menyen bruker da samme svar. */
export async function sharedMe(given) {
  try {
    const v = await given;
    if (!v || typeof v !== 'object') return { me: null, known: false };
    return { me: v.me?.ok ? v.me : null, known: v.known !== false };
  } catch { return { me: null, known: false }; }
}

function topbar(el, { part, app, root, appRoot, me, health, pending, last }) {
  const bar = h('div', 'hn-top-in');
  // Merket: Hofstad.NET-merket til forsiden på den samlede siden («I dag»), også fra en gammel adresse. Hvilken del
  // man står i, viser bytteren.
  const onApp = !!appRoot;
  const brand = link(homeOf(appRoot), 'hn-brand', icon('hofstadnet'));
  brand.setAttribute('aria-label', 'Hofstad.NET, I dag');
  brand.append(h('span', 'hn-brand-t', 'Hofstad.NET'));
  bar.append(brand);
  // Bytteren mellom delene, alltid til adressene på den samlede siden. På app og utlogget vises alle (de har åpne
  // forsider), ellers de personen har.
  const parts = onApp || !me ? PARTS : visibleParts(me, part);
  if (parts.length > 1 || onApp) {
    const sw = h('nav', 'hn-switch');
    sw.setAttribute('aria-label', 'Delene');
    for (const p of parts) {
      const a = link(partHref(p.id, { app: onApp, root: appRoot }), 'hn-switch-a', logo(p.id), h('span', null, p.name));
      if (p.id === part) a.setAttribute('aria-current', 'page');
      else if (app && p.id === last?.id) a.setAttribute('aria-current', 'true');
      sw.append(a);
    }
    bar.append(sw);
  }
  bar.append(h('span', 'hn-grow'));
  bar.append(healthDot(health));
  if (me?.level) {
    const a = link(new URL('konto/', root).pathname, 'hn-konto', levelBadge(me.level.id, me.level.name));
    a.title = `Konto: ${me.name || ''} (${me.level.name})`.replace(' ()', '');
    bar.append(a);
  }
  bar.append(themeButton('hn-round hn-theme'));
  if (me) {
    const k = link(new URL('konto/', root).pathname, 'hn-round', icon('konto'));
    k.setAttribute('aria-label', 'Konto');
    bar.append(k);
  } else if (pending) {
    // Venter på Konto med hintet: en tom plass der Konto-knappen kommer, ikke «Logg inn»
    const p = h('span', 'hn-round hn-pending'); p.setAttribute('aria-hidden', 'true');
    bar.append(p);
  } else {
    bar.append(link(new URL('api/login', root).pathname, 'hn-btn primary hn-login-btn', 'Logg inn'));
  }
  el.classList.add('hn-top');
  el.replaceChildren(bar);
}

/** Menyen som data: Felles øverst, så delene som kategorier (logo, navn og sidene sine). Samme meny på den samlede
 *  siden og på de gamle adressene. menus er menyene til de andre delene ({ id: punkter }), hentet under app. */
export function buildMenu({ part, app, root, appRoot, items, me, last, menus = {}, folded = null }) {
  const onApp = app || !!appRoot;
  const home = homeOf(appRoot);
  // På «I dag» og Søk (app) står delen man kom fra som den aktive
  const cur = part || (app && last ? last.id : null);
  const sections = [];
  // Søk åpner søket over siden man står på (search.js), bare under app. Adressen sok er reserven når det ikke går.
  // På en gammel adresse har delen sitt eget søk i menyen sin.
  const felles = [{ id: 'idag', label: 'I dag', url: home, ico: 'idag' }];
  if (onApp) felles.push({ id: 'sok', label: 'Søk', url: new URL('sok', appRoot).href, ico: 'sok', search: true });
  sections.push({ head: { text: 'Felles' }, groups: [{ name: null, items: felles }] });
  // Delene som kategorier. Innlogget bare de personen har, og den man står i. Delens sider går alltid til den samlede
  // siden. Uten menyen til en del (gammel adresse, eller den svarte ikke) står bare navnet, som lenke til delen.
  // Status sist: den er mest for Admin
  const shown = (me ? visibleParts(me, cur) : PARTS).slice().sort((a, b) => (a.id === 'status') - (b.id === 'status'));
  for (const p of shown) {
    const url = partHref(p.id, { app: onApp, root: appRoot });
    let its = [];
    if (p.id === part && !app) its = items.map((i) => ({ ...i, url: new URL(i.href, root).href }));
    else if (app && last && p.id === last.id) its = last.items.map((i) => ({ ...i, url: new URL(i.href, last.root).href }));
    else if (onApp && Array.isArray(menus[p.id])) its = menus[p.id].map((i) => ({ ...i, url: new URL(i.href, url).href }));
    // Under app har Felles søket, så delens eget søk vises ikke
    if (onApp) its = its.filter((i) => i.id !== 'sok');
    const open = its.length > 0 && !isFolded(p.id, cur, folded);
    sections.push({ cat: p.id, head: { text: p.name, logo: p.id, url }, current: p.id === cur, open, groups: [{ name: null, items: its }] });
  }
  // Innstillinger og Admin ligger nederst ved knappen med navnet og nivået (meCard), ikke som egne punkter her
  return sections;
}

// Hvilke kategorier som er foldet sammen, huskes i nettleseren (localStorage hn.meny.lukket: { id: true/false }).
// Status er foldet fra start når man ikke står i den, siden den mest er for Admin.
const FOLD_KEY = 'hn.meny.lukket';
export function readFolded(store = globalThis.localStorage) {
  try { const v = JSON.parse(store?.getItem(FOLD_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function saveFolded(id, shut, store = globalThis.localStorage) {
  try { const v = readFolded(store); v[id] = shut; store?.setItem(FOLD_KEY, JSON.stringify(v)); } catch { /* lagring av */ }
}
export function isFolded(id, cur, folded) {
  const v = folded || {};
  if (typeof v[id] === 'boolean') return v[id];
  return id === 'status' && cur !== 'status';
}

// Menyene til de andre delene under app (sessionStorage hn.menyer, bare punktene), så alle kategoriene har sidene
// sine uten å vente. Hentes på nytt ved hver side, og menyen tegnes på nytt bare når noe er endret.
const MENUS_KEY = 'hn.menyer';
export function cachedMenus(store = globalThis.sessionStorage) {
  try {
    const v = JSON.parse(store?.getItem(MENUS_KEY));
    const out = {};
    for (const p of PARTS) if (Array.isArray(v?.[p.id])) out[p.id] = cleanItems(v[p.id]);
    return out;
  } catch { return {}; }
}
async function fetchMenus(appRoot, ids) {
  const one = async (id) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
    try {
      const r = await fetch(new URL(`${id}/api/produkt/v1/meny`, appRoot), { credentials: 'same-origin', redirect: 'manual', signal: ctl.signal, headers: { Accept: 'application/json' } });
      const b = r.ok ? await r.json() : null;
      return Array.isArray(b?.items) ? [id, cleanItems(b.items)] : null;
    } catch { return null; } finally { clearTimeout(t); }
  };
  const got = (await Promise.all(ids.map(one))).filter(Boolean);
  return Object.fromEntries(got);
}

/** Punktene i bunnmenyen: de med tab først (høyst n), fylt opp med de første, i menyens rekkefølge. */
export function pickTabs(items, n) {
  const pick = new Set(items.filter((i) => i.tab).slice(0, n));
  for (const i of items) { if (pick.size >= n) break; pick.add(i); }
  return items.filter((i) => pick.has(i));
}

function navLink(i, cls) {
  const a = link(i.url, `${cls}${i.primary ? ' hn-cta' : ''}${i.ext ? ' hn-ext' : ''}`);
  a.append(i.logo ? logo(i.logo) : i.mark ? icon('hofstadnet', { cls: 'hn-mark-s' }) : icon(i.ico || 'pil'), h('span', 'hn-l', i.label));
  if (i.search) a.dataset.hnSearch = '';
  if (i.ext) { a.append(icon('ekstern', { cls: 'hn-ext-mark' })); a.rel = 'noopener'; }
  else if (i.part !== undefined) { a.dataset.part = ''; if (i.part) a.setAttribute('aria-current', 'true'); }
  else if (isActive(i.url)) a.setAttribute('aria-current', 'page');
  return a;
}

function sectionHead(head, cls) {
  const d = h('div', cls);
  if (head.logo) d.append(logo(head.logo));
  d.append(h('span', null, head.text));
  return d;
}

function renderSections(sections, cls, skip = new Set()) {
  const out = [];
  for (const s of sections) {
    const sec = h('div', s.head?.logo ? `${cls}-s ${cls}-s-part` : `${cls}-s`);
    if (s.parts) sec.dataset.parts = '1';
    const kids = [];
    for (const g of s.groups) {
      const its = g.items.filter((i) => !skip.has(i.url));
      if (!its.length) continue;
      if (g.name) kids.push(h('div', `${cls}-g`, g.name));
      for (const i of its) kids.push(navLink(i, `${cls}-a`));
    }
    if (!kids.length) continue;
    if (s.head) sec.append(sectionHead(s.head, s.head.logo ? `${cls}-h ${cls}-h-part` : `${cls}-h`));
    sec.append(...kids);
    out.push(sec);
  }
  return out;
}

function themeButton(cls) {
  const t = h('button', cls); t.type = 'button'; t.setAttribute('data-theme-toggle', ''); t.setAttribute('role', 'switch');
  t.setAttribute('aria-checked', String(document.documentElement.dataset.theme !== 'light'));
  t.setAttribute('aria-label', 'Bytt mellom lys og mørk visning'); t.title = 'Lys eller mørk visning';
  t.append(icon('sol', { cls: 'hn-i-sun' }), icon('maane', { cls: 'hn-i-moon' }));
  return t;
}

function initials(name) {
  return String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '·';
}

/** Nederst i sidemenyen (og i Mer på mobil): delene, temavalget, Admin som egen knapp (bare for Admin) og en linje med
 * navnet og nivået, Innstillinger (tannhjul) og Logg ut som ikonknapper. Ingen meny å åpne. */
function meCard(me, root, parts = null, pending = false) {
  const wrap = h('div', 'hn-me-wrap');
  const card = h('div', 'hn-me');
  if (!me) {
    // Venter på Konto med hintet: kortet står tomt i samme høyde
    if (pending) { card.classList.add('hn-pending'); card.setAttribute('aria-hidden', 'true'); card.append(h('span', 'hn-avatar'), h('span', 'hn-me-t')); }
    else card.append(h('span', 'hn-me-t hn-me-anon', 'Ikke innlogget'));
    wrap.append(...(parts ? [parts] : []), themeChoice(), card);
    return wrap;
  }
  const current = (a) => { if (isActive(new URL(a.href, location.href).href)) a.setAttribute('aria-current', 'page'); return a; };
  // Admin synlig over linjen med navnet. Under app sender Konto videre til delens egen adresse.
  let admin = null;
  if (me.admin) {
    admin = current(link(new URL('konto/admin', root).pathname, 'hn-me-i hn-me-admin', icon('skjold'), h('span', null, 'Admin')));
    // Nye meldinger fra «Meld fra» (bare Admin leser dem, Konto › Admin › Meldinger)
    if (me.reports > 0) {
      const n = h('span', 'hn-me-count', String(me.reports));
      n.setAttribute('aria-label', `${me.reports} nye meldinger`);
      admin.append(n);
    }
  }
  // «Meld fra» for alle innloggede: skriv hva som er feil der du ser det (report.js)
  const meld = h('button', 'hn-me-i hn-me-meld');
  meld.type = 'button';
  meld.append(icon('melding'), h('span', null, 'Meld fra'));
  meld.addEventListener('click', () => openReport(me));
  const who = h('div', 'hn-me-who');
  const txt = h('span', 'hn-me-t');
  const name = h('b', null, me.name || 'Konto');
  if (me.name) name.title = me.name;
  txt.append(name);
  if (me.level) txt.append(levelBadge(me.level.id, me.level.name));
  who.append(h('span', 'hn-avatar', initials(me.name)), txt);
  // Ikonknappene med tekst ved hold over og for skjermleser. Logg ut står sist, med en strek imellom, så den ikke
  // trykkes ved et uhell.
  const tool = (href, ico, label, cls = '') => {
    const a = link(href, `hn-me-b${cls}`, icon(ico));
    a.title = label; a.setAttribute('aria-label', label);
    return a;
  };
  const tools = h('div', 'hn-me-tools');
  tools.append(current(tool(new URL('konto/', root).pathname, 'innstillinger', 'Innstillinger')), h('span', 'hn-me-sep'),
    tool('/cdn-cgi/access/logout', 'loggut', 'Logg ut', ' hn-me-out'));
  card.append(who, tools);
  wrap.append(...(parts ? [parts] : []), themeChoice(), meld, ...(admin ? [admin] : []), card);
  return wrap;
}

// «Meld fra»: roten og delen settes av mountShell. Mer-arket lukkes først, så skjermbildet viser siden. Delene kan
// åpne den selv med en begynnelse på meldingen (opts.text, opts.kind), f.eks. «Meld fra om endring» på et flysted.
let reportCtx = null;
export async function openReport(me = null, opts = {}) {
  if (!reportCtx) return false;
  sheetClose();
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  try {
    const m = await import('./report.js');
    return await m.openReport({ ...reportCtx, me, text: opts.text || '', kind: opts.kind || '' });
  } catch { return false; }
}

// Temavalget med tre valg, som i Flylogg: lys, som systemet og mørk. Samme informasjonskapsel (hn_visning) som
// theme.js på sidene bruker, så valget gjelder på alle sidene på domenet.
const THEMES = [['light', 'sol', 'Lys'], ['auto', 'skjerm', 'Som systemet'], ['dark', 'maane', 'Mørk']];
function themeNow() {
  const m = /(?:^|;\s*)hn_visning=(light|dark|auto)(?:;|$)/.exec(document.cookie || '');
  return m ? m[1] : document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}
function cookieDomain() {
  const host = location.hostname || '';
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return '';
  const p = host.split('.');
  return p.length >= 3 ? p.slice(1).join('.') : host;
}
export function setTheme(choice) {
  if (!THEMES.some(([id]) => id === choice)) return;
  let c = `hn_visning=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`;
  if (location.protocol === 'https:') c += '; Secure';
  const d = cookieDomain();
  if (d) c += `; Domain=${d}`;
  document.cookie = c;
  const dark = choice === 'auto' ? !(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) : choice === 'dark';
  const t = dark ? 'dark' : 'light';
  const root = document.documentElement;
  const changed = root.dataset.theme !== t;
  root.dataset.theme = t;
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.setAttribute('aria-checked', String(dark)));
  document.querySelectorAll('.hn-themes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.choice === choice)));
  if (changed) window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
}
function themeChoice() {
  const g = h('div', 'hn-themes'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Visning');
  const now = themeNow();
  for (const [id, ico, label] of THEMES) {
    const b = h('button'); b.type = 'button'; b.dataset.choice = id; b.title = label; b.setAttribute('aria-label', label);
    b.setAttribute('aria-pressed', String(id === now));
    b.append(icon(ico));
    b.addEventListener('click', () => setTheme(id));
    g.append(b);
  }
  return g;
}

function healthDot(health) {
  const dot = h('span', 'hn-dot'); dot.hidden = true;
  if (health && typeof health.then === 'function') {
    health.then((s) => {
      if (!HEALTH[s]) return;
      dot.className = `hn-dot hn-dot-${s}`; dot.title = HEALTH[s]; dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', `Drift: ${HEALTH[s]}`); dot.hidden = false;
    }).catch(() => {});
  }
  return dot;
}

/** Kategoriene: navnet med logo (lenke til delen), en knapp som folder sammen, og sidene. Foldingen huskes og gjelder
 * både sidemenyen og Mer. */
/** Hvilken kategori som står åpen i Mer på mobil: bare én om gangen, så de andre ikke skyver den ut av arket.
 *  Den man står i, hvis den er åpen, ellers den første åpne. */
export function sheetOpen(sections) {
  const open = sections.filter((s) => s.cat && s.open);
  return (open.find((s) => s.current) || open[0])?.cat ?? null;
}

function renderCats(sections, cls, skip = new Set()) {
  const out = [];
  // I Mer (mobil) er kategoriene et trekkspill: én åpen om gangen. Sidemenyen på PC følger det som er lagret.
  const one = cls === 'hn-sheet';
  const only = one ? sheetOpen(sections) : null;
  for (const s of sections) {
    if (!s.cat) continue;
    const sec = h('div', `${cls}-s hn-cat${s.current ? ' hn-cat-cur' : ''}`);
    sec.dataset.cat = s.cat;
    const hd = h('div', 'hn-cat-h');
    const name = link(s.head.url, 'hn-cat-a', logo(s.head.logo), h('span', 'hn-l', s.head.text));
    name.dataset.part = '';
    if (s.current) name.setAttribute('aria-current', 'true');
    hd.append(name);
    const its = s.groups[0].items.filter((i) => !skip.has(i.url));
    const body = h('div', 'hn-cat-b');
    for (const i of its) body.append(navLink(i, `${cls}-a`));
    if (its.length) {
      const id = `hn-cat-${cls}-${s.cat}`;
      body.id = id;
      const b = h('button', 'hn-cat-t'); b.type = 'button';
      b.setAttribute('aria-controls', id);
      const set = (open) => { body.hidden = !open; b.setAttribute('aria-expanded', String(open)); b.setAttribute('aria-label', `${open ? 'Skjul' : 'Vis'} sidene i ${s.head.text}`); b.title = open ? 'Skjul' : 'Vis'; };
      set(one ? s.cat === only : s.open);
      b.append(icon('pil', { cls: 'hn-cat-car' }));
      b.addEventListener('click', () => {
        const open = body.hidden;
        saveFolded(s.cat, !open);
        if (one && open) {
          // De andre i arket foldes sammen uten å lagres, så sidemenyen på PC beholder sitt
          sec.parentElement?.querySelectorAll('.hn-cat .hn-cat-t[aria-expanded="true"]').forEach((x) => {
            const bd = document.getElementById(x.getAttribute('aria-controls'));
            if (bd) bd.hidden = true;
            const nm = x.closest('.hn-cat')?.querySelector('.hn-cat-a .hn-l')?.textContent || '';
            x.setAttribute('aria-expanded', 'false'); x.setAttribute('aria-label', `Vis sidene i ${nm}`); x.title = 'Vis';
          });
        }
        // Samme kategori i sidemenyen og i Mer følger med
        document.querySelectorAll(`.hn-cat[data-cat="${s.cat}"] .hn-cat-t`).forEach((x) => {
          const bd = document.getElementById(x.getAttribute('aria-controls'));
          if (bd) bd.hidden = !open;
          x.setAttribute('aria-expanded', String(open)); x.setAttribute('aria-label', `${open ? 'Skjul' : 'Vis'} sidene i ${s.head.text}`); x.title = open ? 'Skjul' : 'Vis';
        });
        if (one && open) sec.scrollIntoView({ block: 'nearest' });
      });
      hd.append(b);
    }
    sec.append(hd);
    if (its.length) sec.append(body);
    out.push(sec);
  }
  return out;
}

function nav(el, opts) {
  const { app, root, appRoot, me, pending } = opts;
  const sections = buildMenu(opts);
  // Sidemenyen på PC: merket øverst, gruppene med ikoner, delene, Admin og kortet nederst
  const side = h('div', 'hn-side');
  const brand = link(homeOf(appRoot), 'hn-side-brand', icon('hofstadnet'));
  brand.setAttribute('aria-label', 'Hofstad.NET, I dag');
  brand.append(h('span', null, 'Hofstad.NET'));
  const head = h('div', 'hn-side-top');
  head.append(brand, healthDot(opts.health));
  side.append(head);
  // Felles øverst, så delene som kategorier med sidene sine
  const fel = sections.filter((x) => !x.cat);
  const list = h('div', 'hn-side-list');
  list.append(...renderSections(fel, 'hn-side'), ...renderCats(sections, 'hn-side'));
  side.append(list, meCard(me, root, null, pending));
  // Bunnmenyen på mobil: tre faste plasser og pluss i midten, resten under Mer i de samme gruppene
  const flat = sections.flatMap((s) => s.groups.flatMap((g) => g.items));
  const own = sections.filter((s) => s.cat && s.current).flatMap((s) => s.groups.flatMap((g) => g.items));
  const primary = own.find((i) => i.primary);
  let slots;
  if (app) slots = sections.find((x) => x.head?.text === 'Felles').groups[0].items.slice(0, 3);
  else slots = [flat[0], ...pickTabs(own.filter((i) => i !== primary), 2)];
  const bottom = h('div', 'hn-bottom');
  const add = (s) => {
    const a = link(s.url, 'hn-bottom-a', s.logo ? logo(s.logo) : icon(s.ico || 'pil'), h('span', null, s.label));
    if (s.search) a.dataset.hnSearch = '';
    else if (isActive(s.url)) a.setAttribute('aria-current', 'page');
    bottom.append(a);
  };
  slots.slice(0, 2).forEach(add);
  if (primary) {
    const a = link(primary.url, 'hn-bottom-a hn-bottom-cta', (() => { const c = h('span', 'hn-bottom-plus'); c.append(icon('pluss')); return c; })(), h('span', null, primary.label));
    if (isActive(primary.url)) a.setAttribute('aria-current', 'page');
    bottom.append(a);
  }
  slots.slice(2).forEach(add);
  const skip = new Set([...slots.map((s) => s.url), primary?.url].filter(Boolean));
  const sheet = h('div', 'hn-sheet'); sheet.hidden = true; sheet.id = 'hn-sheet';
  // Mer: Felles og kategoriene som i sidemenyen (uten det som står i bunnmenyen), så temavalget og deg nederst
  sheet.append(...renderSections(fel, 'hn-sheet', skip), ...renderCats(sections, 'hn-sheet', skip));
  if (me || pending) sheet.append(meCard(me, root, null, pending));
  const m = h('button', 'hn-bottom-a'); m.type = 'button'; m.setAttribute('aria-expanded', 'false'); m.setAttribute('aria-controls', 'hn-sheet');
  m.append(icon('mer'), h('span', null, 'Mer'));
  // Arket åpnes alltid fra toppen, så første del ikke står skjult over kanten
  m.addEventListener('click', () => { sheet.hidden = !sheet.hidden; if (!sheet.hidden) sheet.scrollTop = 0; m.setAttribute('aria-expanded', String(!sheet.hidden)); });
  // Arket lukkes når man velger noe i det, og når adressen skifter (hash-ruter i delene)
  const close = () => { if (!sheet.hidden) { sheet.hidden = true; m.setAttribute('aria-expanded', 'false'); } };
  sheet.addEventListener('click', (e) => { if (e.target.closest('a[href]')) close(); });
  sheetClose = close;
  if (sheet.childElementCount) bottom.append(m);
  el.classList.add('hn-nav');
  el.setAttribute('aria-label', 'Meny');
  el.replaceChildren(side, bottom, sheet);
}

// Søket i Felles: delene personen har og roten på app, satt når menyen tegnes med svaret fra Konto.
let searchCtx = null;
/** Delene søket skal gå i: de personen har (me.sites), i fast rekkefølge. */
export function searchParts(me) {
  const has = new Set(Array.isArray(me?.sites) ? me.sites : []);
  return PARTS.filter((p) => has.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
}
/** Åpner søket over siden. Går ikke det (ingen meny ennå, eller search.js lastes ikke), gir den false. */
export async function openSearch(q = '') {
  if (!searchCtx) return false;
  sheetClose();
  try {
    const m = await import('./search.js');
    return m.openSearch({ ...searchCtx, q }) === true;
  } catch { return false; }
}
let searchListening = false;
function listenSearch() {
  if (searchListening) return;
  searchListening = true;
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[data-hn-search]') : null;
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button > 0) return;
    e.preventDefault();
    openSearch().then((ok) => { if (!ok) location.href = a.href; });
  });
  // «/» eller Ctrl+K (Cmd+K) åpner søket, når man ikke står i et felt
  document.addEventListener('keydown', (e) => {
    if (!searchCtx || e.defaultPrevented) return;
    const k = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!k && !slash) return;
    const t = e.target;
    if (slash && t instanceof Element && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))) return;
    e.preventDefault();
    openSearch();
  });
}

let escListening = false;
function listenEsc() {
  if (escListening) return;
  escListening = true;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const sheet = document.getElementById('hn-sheet');
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    const m = document.querySelector('[aria-controls="hn-sheet"]');
    m?.setAttribute('aria-expanded', 'false'); m?.focus();
  });
}

/** «Hopp til innholdet» først på siden, når siden ikke har sin egen. Hoppet flytter fokus uten å endre adressen, så
 *  sider som bruker #/… til sidene (Flylogg) ikke bytter side. Målet er den synlige main. */
export function skipLink(doc = document) {
  if (doc.querySelector('a.skip, a.hn-skip')) return null;
  const visible = () => [...doc.querySelectorAll('main, [role="main"]')].find((m) => m.getClientRects().length);
  const target = visible();
  if (target && !target.id) target.id = 'hn-innhold';
  const a = doc.createElement('a'); a.className = 'hn-skip'; a.href = `#${target?.id || 'hn-innhold'}`; a.textContent = 'Hopp til innholdet';
  a.addEventListener('click', (e) => {
    const main = visible();
    if (!main) return;
    e.preventDefault();
    if (!main.hasAttribute('tabindex')) { main.tabIndex = -1; main.classList.add('hn-skip-to'); }
    main.focus({ preventScroll: true }); main.scrollIntoView({ block: 'start' });
  });
  doc.body.prepend(a);
  return a;
}

let shellListening = false;
let sheetClose = () => {};

/** Står siden under app.hofstad.net (eller app.<noe> lokalt og i prøver)? */
export function onAppHost(loc) { return /^app\./.test(loc?.hostname || ''); }

/** Bygger toppfeltet og menyen. Gir { me } når Konto har svart. */
export async function mountShell(opts = {}) {
  // «Logg ut» rydder lokale data om brukeren fra alle delene først (local.js)
  guardLogout(document);
  const root = opts.root ? new URL(opts.root, location.href) : rootOf(import.meta.url);
  const app = opts.app === true;
  const part = app ? null : opts.part;
  const items = cleanItems(opts.items);
  const top = document.querySelector('[data-hn-top]');
  const navEl = document.querySelector('[data-hn-nav]');
  // På app.hofstad.net: roten til skallet, både i skallet selv og når en del står under /<del>/
  // underApp: true gjør det samme lokalt, der verten ikke begynner med app.
  const appRoot = app ? root : onAppHost(location) || opts.underApp === true ? new URL('/', location.origin) : null;
  // Helsesjekken kjøres én gang per side, selv om toppfeltet og menyen tegnes på nytt
  const health = typeof opts.health === 'function' ? Promise.resolve().then(opts.health).catch(() => null) : null;
  // Under app: delen huskes når man står i den, og vises på «I dag» og Søk
  if (appRoot && part && items.length) rememberPart(part, root, items);
  const last = app ? lastPart(appRoot) : null;
  const base = { part, app, root, appRoot, items, health, last, menus: appRoot ? cachedMenus() : {}, folded: readFolded() };
  reportCtx = { root: root.href, part: app ? 'app' : String(part || '') };
  // Først uten Konto, så siden har toppfelt med en gang. Så på nytt når svaret kommer.
  // Uten innlogging bare toppfeltet (merket, delene, tema og Logg inn). Sidemenyen og bunnmenyen kommer når
  // delen gir menypunkter og Konto kjenner personen. Har delen punkter, tegnes menyen med en gang, så innloggede
  // ikke ser den hoppe inn.
  const side = (on, me, pending = false) => {
    if (!navEl) return;
    document.body.classList.toggle('hn-has-side', on);
    if (on) nav(navEl, { ...base, me, pending }); else { navEl.replaceChildren(); navEl.classList.remove('hn-nav'); }
  };
  const wantsSide = (me) => !!me && (app || items.length > 0 || opts.side === true);
  // Med hintet: siste svar fra Konto i fanen, eller en ventende meny uten «Logg inn», til svaret kommer
  const hint = hinted();
  const early = cachedMe();
  const pending = hint && !early;
  if (top) topbar(top, { ...base, me: early, pending });
  side(early ? wantsSide(early) : (!app && items.length > 0) || (pending && (app || opts.side === true)), early, pending);
  document.body.classList.add('hn-shell');
  skipLink();
  listenEsc();
  if (appRoot) listenSearch();
  if (!shellListening) {
    shellListening = true;
    const sync = () => document.querySelectorAll('.hn-nav a[href]:not([data-part])').forEach((a) => { if (isActive(a.href)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    window.addEventListener('hashchange', () => { sync(); sheetClose(); });
    window.addEventListener('popstate', () => { sync(); sheetClose(); });
  }
  // Siden kan dele sitt eget oppslag (opts.me, et løfte om { me, known }), så forsiden og menyen alltid er enige og
  // personen bare slås opp én gang. Ellers spør menyen selv.
  const got = opts.me ? await sharedMe(opts.me) : await loadMe(root);
  // Ukjent innlogging: det som står, blir stående (siste svar i fanen eller den ventende menyen), og «Logg inn» tegnes
  // ikke over innhold siden alt viser. Uten noe å stå på, ingen søk.
  if (!got.known && !early) { searchCtx = null; return { me: null, known: false }; }
  const me = got.known ? got.me : early;
  if (got.known) rememberMe(me);
  if (me) setHint();
  // Tegnes på nytt bare når svaret er annerledes enn det som står, så menyen ikke blinker
  const same = early && me && JSON.stringify(slimMe(me)) === JSON.stringify(early);
  if (!same) {
    if (top && (me || hint)) topbar(top, { ...base, me });
    // side: true gir sidemenyen også uten egne punkter (Konto-siden, der Innstillinger og Admin ligger i knappen nederst)
    side(me ? wantsSide(me) : !app && items.length > 0, me);
  }
  // Under app: menyene til de andre delene personen har, så kategoriene får sidene sine. Tegnes på nytt bare ved endring.
  if (appRoot && me && wantsSide(me)) {
    const ids = visibleParts(me, part).map((p) => p.id).filter((id) => id !== part);
    const got = await fetchMenus(appRoot, ids);
    const next = { ...base.menus, ...got };
    if (JSON.stringify(next) !== JSON.stringify(base.menus)) {
      base.menus = next;
      try { sessionStorage.setItem(MENUS_KEY, JSON.stringify(next)); } catch { /* lagring av */ }
      side(true, me);
    }
  }
  // Søket i Felles: bare under app, og bare innlogget. Forsiden på app åpner det med ?q= (reserven sok?q= sender dit).
  searchCtx = appRoot && me ? { appRoot: appRoot.href, parts: searchParts(me) } : null;
  if (app && searchCtx) {
    const q = (new URLSearchParams(location.search).get('q') || '').trim();
    if (q) openSearch(q);
  }
  return { me, known: got.known };
}

// Fellespakken: ikonene bygges uten HTML fra tekst, og filene leveres bare under kjente navn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { handle } from '../../src/http.js';

// En liten DOM for ikonene
const mk = (tag) => ({ tag, attrs: {}, kids: [], className: '', setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.kids.push(...c); } });
globalThis.document = { createElementNS: (_ns, t) => mk(t), createElement: (t) => mk(t) };
const { icon, logo, ICONS, PART_LOGOS } = await import('../../public/shell/v1/icons.js');

test('alle ikonene bygges, og logoene til delene finnes', () => {
  for (const n of ICONS) {
    const s = icon(n);
    assert.equal(s.tag, 'svg');
    assert.ok(s.kids.length > 0, n);
    assert.equal(s.attrs['aria-hidden'], 'true');
  }
  for (const n of PART_LOGOS) assert.ok(ICONS.includes(n));
  assert.equal(icon('status', { label: 'Status' }).attrs['aria-label'], 'Status');
  assert.equal(logo('vaeret').className, 'hn-logo hn-logo-vaeret');
  assert.throws(() => icon('ukjent'), RangeError);
});

test('fellespakken bruker aldri innerHTML eller innebygd stil', () => {
  for (const f of readdirSync(new URL('../../public/shell/v1/', import.meta.url)).filter((f) => f.endsWith('.js'))) {
    const s = readFileSync(new URL(`../../public/shell/v1/${f}`, import.meta.url), 'utf8');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\.style\s*=|setAttribute\(\s*['"]style/.test(s), f);
  }
});

test('filene i v1 leveres med CSP, og bare under kjente navn', async () => {
  const files = { '/shell/v1/tokens.css': 'a', '/shell/v1/icons.js': 'b', '/shell/v1/fonts/inter-latin-400-normal.woff2': 'c' };
  const env = { ASSETS: { fetch: async (r) => { const p = new URL(r.url).pathname; return p in files ? new Response(files[p]) : new Response('', { status: 404 }); } } };
  const get = (p) => handle(new Request('https://wx.example.invalid' + p), env, {});
  let r = await get('/konto/shell/v1/tokens.css');
  assert.equal(r.status, 200); assert.match(r.headers.get('Content-Security-Policy'), /default-src 'none'/);
  r = await get('/konto/shell/v1/fonts/inter-latin-400-normal.woff2');
  assert.equal(r.status, 200); assert.match(r.headers.get('Cache-Control'), /immutable/);
  assert.equal((await get('/konto/shell/v1/../http.js')).status, 404);
  assert.equal((await get('/konto/shell/v2/tokens.css')).status, 404);
  assert.equal((await get('/konto/shell/v1/fonts/x.ttf')).status, 404);
});

test('toppfeltet viser bare delene personen har, og menypunktene renskes', async () => {
  const { visibleParts, cleanItems, groupItems, partHref } = await import('../../public/shell/v1/shell.js');
  assert.deepEqual(visibleParts({ sites: ['vaeret'] }, 'status').map((p) => p.id), ['vaeret', 'status']);
  assert.deepEqual(visibleParts(null, 'flylogg').map((p) => p.id), ['flylogg']);
  assert.deepEqual(visibleParts({ sites: ['ukjent', 'status'] }, null).map((p) => p.id), ['status']);
  const items = cleanItems([
    { label: 'Turer', href: 'turer' }, { label: 'Logg', href: 'logg', primary: true }, { label: 'To', href: 'to', primary: true },
    { label: 'Ut', href: 'https://example.invalid/' }, { label: 'Ut2', href: '//example.invalid/' }, { label: 'JS', href: 'javascript:alert(1)' },
    { label: '', href: 'tom' }, { label: 'Ikon', href: 'i', icon: 'status' }, { label: 'Feil ikon', href: 'f', icon: '<svg>' },
    ...Array.from({ length: 10 }, (_, i) => ({ label: `P${i}`, href: `p${i}` })),
  ]);
  assert.equal(items.length, 12);
  assert.deepEqual(items.filter((i) => i.primary).map((i) => i.label), ['Logg']);
  assert.ok(!items.some((i) => /^(Ut|Ut2|JS)$/.test(i.label)));
  assert.equal(items.find((i) => i.label === 'Ikon').ico, 'status');
  assert.equal(items.find((i) => i.label === 'Feil ikon').ico, null);
  // Grupper: tekst eller { label }, høyst 30 tegn, og punkter uten gruppe først
  const g = cleanItems([{ label: 'A', href: 'a', group: 'Meg' }, { label: 'B', href: 'b' }, { label: 'C', href: 'c', group: { id: 'f', label: 'Fellesskap' } },
    { label: 'D', href: 'd', group: 'x'.repeat(40) }, { label: 'E', href: 'e', group: 'Meg' }]);
  assert.equal(g[3].group.length, 30);
  assert.deepEqual(groupItems(g).map((x) => [x.name, x.items.map((i) => i.label).join('')]), [[null, 'B'], ['Meg', 'AE'], ['Fellesskap', 'C'], ['x'.repeat(30), 'D']]);
  const root = new URL('https://app.example.invalid/');
  assert.equal(partHref('vaeret', { app: true, root }), 'https://app.example.invalid/vaeret/');
  assert.equal(partHref('status', { app: false, root }), 'https://status.hofstad.net/');
  assert.equal(partHref('ukjent', { app: true, root }), null);
});

test('bunnmenyen tar punktene med tab, fylt opp med de første', async () => {
  const { pickTabs } = await import('../../public/shell/v1/shell.js');
  const it = ['Oversikt', 'Turer', 'Utstyr', 'Dag', 'Klubb'].map((label) => ({ label, tab: label === 'Turer' || label === 'Dag' }));
  assert.deepEqual(pickTabs(it, 3).map((i) => i.label), ['Oversikt', 'Turer', 'Dag']);
  assert.deepEqual(pickTabs(it.map((i) => ({ ...i, tab: false })), 3).map((i) => i.label), ['Oversikt', 'Turer', 'Utstyr']);
  assert.deepEqual(pickTabs(it, 2).map((i) => i.label), ['Turer', 'Dag']);
});

test('under app.hofstad.net gjelder appens forside og alle delene', async () => {
  const { onAppHost } = await import('../../public/shell/v1/shell.js');
  assert.equal(onAppHost({ hostname: 'app.hofstad.net' }), true);
  assert.equal(onAppHost({ hostname: 'app.localhost' }), true);
  assert.equal(onAppHost({ hostname: 'status.hofstad.net' }), false);
  assert.equal(onAppHost({ hostname: 'wrapp.hofstad.net' }), false);
});

test('under app: søk ett sted, delene som egne linjer og delens meny uten søk', async () => {
  const { buildMenu, cleanItems } = await import('../../public/shell/v1/shell.js');
  const appRoot = new URL('https://app.example.invalid/');
  const home = buildMenu({ app: true, root: appRoot, appRoot, items: [], me: null, search: true });
  assert.deepEqual(home.find((x) => x.head?.text === 'Felles').groups[0].items.map((i) => i.id), ['idag']);
  assert.ok(!home.some((x) => x.under), 'ingen delmeny på forsiden');
  const items = cleanItems([{ id: 'sok', label: 'Søk', href: '#/sok' }, { id: 'turer', label: 'Turer', href: '#/turer' }]);
  const part = buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me: { sites: [] } });
  const deler = part.find((x) => x.parts).groups[0].items;
  assert.deepEqual(deler.filter((i) => i.part).map((i) => i.id), ['flylogg']);
  assert.ok(deler.every((i) => typeof i.part === 'boolean'), 'delene har part, så aktiv-markeringen ikke byttes ut');
  assert.deepEqual(part.find((x) => x.under).groups.flatMap((g) => g.items.map((i) => i.id)), ['turer']);
  assert.deepEqual(part.at(-1).groups[0].items.map((i) => i.id), ['konto', 'blogg']);
  // Innstillinger og Admin står samlet i Konto, Admin bare for Admin
  const own = buildMenu({ part: 'vaeret', root: new URL('https://wx.example.invalid/'), items, me: { sites: ['vaeret'], admin: true } });
  const hn = own.at(-1).groups[0].items;
  assert.deepEqual(hn.filter((i) => ['konto', 'admin'].includes(i.id)).map((i) => [i.label, i.url]),
    [['Innstillinger', 'https://wx.example.invalid/konto/'], ['Admin', 'https://wx.example.invalid/konto/admin']]);
  const basic = buildMenu({ part: 'vaeret', root: new URL('https://wx.example.invalid/'), items, me: { sites: ['vaeret'] } });
  assert.ok(!basic.at(-1).groups[0].items.some((i) => i.id === 'admin'), 'Admin vises ikke for andre');
});

test('Mer lukkes ved valg og når adressen skifter', () => {
  const src = readFileSync(new URL('../../public/shell/v1/shell.js', import.meta.url), 'utf8');
  assert.match(src, /sheet\.addEventListener\('click', \(e\) => \{ if \(e\.target\.closest\('a\[href\]'\)\) close\(\)/);
  assert.match(src, /addEventListener\('hashchange', \(\) => \{ sync\(\); sheetClose\(\); \}\)/);
});

test('utloggingen rydder det delene har meldt fra om, og lar resten stå', async () => {
  const { clearLocalData, guardLogout } = await import('../../public/shell/v1/local.js');
  const store = new Map([
    ['hn.lokalt.flylogg', JSON.stringify({ ls: ['flylogg.extAir', 'flylogg.localOwner'], caches: ['flylogg-turer'], idb: ['flylogg-delt'] })],
    ['hn.lokalt.ugyldig', '{ikke json'],
    ['flylogg.extAir', '1'], ['flylogg.localOwner', 'u1'], ['hn_tema', 'dark'], ['wx.favorites', '[]'],
  ]);
  const ls = { get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k) };
  const gone = { caches: [], idb: [] };
  const env = {
    localStorage: ls,
    caches: { delete: async (n) => { gone.caches.push(n); return true; } },
    indexedDB: { deleteDatabase: (n) => { gone.idb.push(n); const q = {}; setTimeout(() => q.onsuccess?.(), 0); return q; } },
  };
  const r = await clearLocalData(env);
  assert.deepEqual(r, { ls: 2, caches: 1, idb: 1 });
  assert.deepEqual([...store.keys()].sort(), ['hn_tema', 'wx.favorites']);
  assert.deepEqual(gone, { caches: ['flylogg-turer'], idb: ['flylogg-delt'] });
  // En database som aldri svarer, holder ikke utloggingen igjen
  store.set('hn.lokalt.x', JSON.stringify({ idb: ['henger'] }));
  const t = Date.now();
  await clearLocalData({ ...env, indexedDB: { deleteDatabase: () => ({}) } }, 50);
  assert.ok(Date.now() - t < 1000);

  // Klikk på «Logg ut»: rydder og går så til utloggingen hos Access. Andre lenker får være.
  class El { constructor(href) { this.href = 'https://app.example.invalid' + href; this.h = href; } closest() { return this; } getAttribute() { return this.h; } }
  let handler = null; const doc = { addEventListener: (_, fn) => { handler = fn; } };
  const loc = { href: 'https://app.example.invalid/flylogg/' };
  store.set('hn.lokalt.flylogg', JSON.stringify({ ls: ['flylogg.localOwner'] })); store.set('flylogg.localOwner', 'u2');
  guardLogout(doc, { ...env, Element: El, location: loc });
  let prevented = false;
  handler({ target: new El('/flylogg/#/turer'), preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  handler({ target: new El('/cdn-cgi/access/logout'), preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(loc.href, 'https://app.example.invalid/cdn-cgi/access/logout');
  assert.equal(store.has('flylogg.localOwner'), false);
});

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
    { label: 'JS2', href: 'java\nscript:alert(1)' }, { label: 'JS3', href: ' javascript:x' }, { label: 'Ut3', href: '/\\example.invalid' }, { label: 'Ut4', href: '\\\\example.invalid/x' },
    { label: '', href: 'tom' }, { label: 'Ikon', href: 'i', icon: 'status' }, { label: 'Feil ikon', href: 'f', icon: '<svg>' },
    ...Array.from({ length: 10 }, (_, i) => ({ label: `P${i}`, href: `p${i}` })),
  ]);
  assert.equal(items.length, 14, 'høyst 14 punkter');
  assert.deepEqual(items.filter((i) => i.primary).map((i) => i.label), ['Logg']);
  assert.ok(!items.some((i) => /^(Ut\d?|JS\d?)$/.test(i.label)));
  assert.equal(items.find((i) => i.label === 'Ikon').ico, 'status');
  assert.equal(items.find((i) => i.label === 'Feil ikon').ico, null);
  // Grupper: tekst eller { label }, høyst 30 tegn, og punkter uten gruppe først
  const g = cleanItems([{ label: 'A', href: 'a', group: 'Meg' }, { label: 'B', href: 'b' }, { label: 'C', href: 'c', group: { id: 'f', label: 'Fellesskap' } },
    { label: 'D', href: 'd', group: 'x'.repeat(40) }, { label: 'E', href: 'e', group: 'Meg' }]);
  assert.equal(g[3].group.length, 30);
  assert.deepEqual(groupItems(g).map((x) => [x.name, x.items.map((i) => i.label).join('')]), [[null, 'B'], ['Meg', 'AE'], ['Fellesskap', 'C'], ['x'.repeat(30), 'D']]);
  const root = new URL('https://app.example.invalid/');
  assert.equal(partHref('vaeret', { app: true, root }), 'https://app.example.invalid/vaeret/');
  // Fra en gammel adresse går delene til den samlede siden, ikke til delens egen vert
  assert.equal(partHref('status', { app: false, root }), 'https://app.hofstad.net/status/');
  assert.equal(partHref('flylogg', { app: false, root }), 'https://app.hofstad.net/flylogg/');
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
  const home = buildMenu({ app: true, root: appRoot, appRoot, items: [], me: null });
  const felles = home.find((x) => x.head?.text === 'Felles').groups[0].items;
  assert.deepEqual(felles.map((i) => i.id), ['idag', 'sok']);
  assert.equal(felles[1].search, true, 'Søk åpner søket over siden');
  assert.equal(felles[1].url, 'https://app.example.invalid/sok');
  assert.ok(home.filter((x) => x.cat).every((x) => x.groups[0].items.length === 0 && !x.current), 'uten menyene: bare navnene på forsiden');
  const items = cleanItems([{ id: 'sok', label: 'Søk', href: '#/sok' }, { id: 'turer', label: 'Turer', href: '#/turer' }]);
  const part = buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me: { sites: [] } });
  assert.deepEqual(part.filter((x) => x.current).map((x) => x.cat), ['flylogg']);
  assert.deepEqual(part.filter((x) => x.cat).map((x) => x.cat), ['flylogg'], 'innlogget bare delene personen har, og den man står i');
  assert.deepEqual(part.find((x) => x.cat === 'flylogg').groups[0].items.map((i) => i.id), ['turer'], 'delens eget søk vises ikke under app');
  // Ingen lenke til bloggen, og ingen tom Hofstad.NET-gruppe under app
  assert.ok(!part.some((x) => x.head?.text === 'Hofstad.NET'));
  // Innstillinger og Admin ligger nederst ved knappen med navnet, ikke som punkter i menyen
  const own = buildMenu({ part: 'vaeret', root: new URL('https://wx.example.invalid/'), items, me: { sites: ['vaeret'], admin: true } });
  assert.ok(!own.flatMap((x) => x.groups.flatMap((g) => g.items)).some((i) => ['konto', 'admin'].includes(i.id)));
  const src = readFileSync(new URL('../../public/shell/v1/shell.js', import.meta.url), 'utf8');
  assert.match(src, /if \(me\.admin\) \{\n\s+admin = current\(link\(new URL\('konto\/admin', root\)/, 'Admin bare for Admin');
  // Innstillinger og Logg ut er ikonknapper med tekst på linjen med navnet, ingen meny å åpne
  assert.match(src, /tool\(new URL\('konto\/', root\)\.pathname, 'innstillinger', 'Innstillinger'\)/);
  assert.match(src, /tool\('\/cdn-cgi\/access\/logout', 'loggut', 'Logg ut'/);
  assert.match(src, /a\.title = label; a\.setAttribute\('aria-label', label\)/);
  assert.doesNotMatch(src, /hn-me-menu|aria-expanded', 'false'\); who/, 'ingen navnemeny');
});

test('på en gammel adresse peker menyen til den samlede siden, uten «Alt samlet»', async () => {
  const { buildMenu, cleanItems } = await import('../../public/shell/v1/shell.js');
  const items = cleanItems([{ id: 'sok', label: 'Søk', href: 'sok' }, { id: 'oversikt', label: 'Oversikt', href: './' }]);
  const own = buildMenu({ part: 'status', root: new URL('https://status.example.invalid/'), items, me: { sites: ['status', 'vaeret'] } });
  const felles = own.find((x) => x.head?.text === 'Felles').groups[0].items;
  assert.deepEqual(felles.map((i) => [i.id, i.url]), [['idag', 'https://app.hofstad.net/']], 'I dag til forsiden, søket er delens eget');
  const cats = own.filter((x) => x.cat);
  assert.ok(cats.every((x) => x.head.url.startsWith('https://app.hofstad.net/')), 'alle delene til app.hofstad.net');
  assert.deepEqual(cats.map((x) => x.cat), ['vaeret', 'status'], 'innlogget bare delene personen har');
  assert.deepEqual(cats.filter((x) => x.current).map((x) => x.cat), ['status']);
  assert.equal(cats.find((x) => x.cat === 'status').open, true, 'Status er åpen når man står i den');
  const all = own.flatMap((x) => x.groups.flatMap((g) => g.items));
  assert.ok(!all.some((i) => i.label === 'Alt samlet' || i.id === 'app'));
  assert.ok(!own.some((x) => x.head?.text === 'Hofstad.NET'));
  // Delens egne punkter blir på delens adresse, med eget søk
  assert.deepEqual(own.find((x) => x.cat === 'status').groups.flatMap((g) => g.items.map((i) => i.url)), ['https://status.example.invalid/sok', 'https://status.example.invalid/']);
});

test('under app: «I dag» viser menyen til delen man kom fra', async () => {
  const { buildMenu, cleanItems, rememberPart, lastPart } = await import('../../public/shell/v1/shell.js');
  const appRoot = new URL('https://app.example.invalid/');
  const store = new Map(); const ss = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  assert.equal(lastPart(appRoot, ss), null, 'ny fane: ingen del');
  const items = cleanItems([{ id: 'sok', label: 'Søk', href: '#/sok' }, { id: 'turer', label: 'Turer', href: '#/turer', icon: 'sok' }]);
  rememberPart('flylogg', new URL('flylogg/', appRoot), items, ss);
  const last = lastPart(appRoot, ss);
  assert.equal(last.id, 'flylogg');
  const home = buildMenu({ app: true, root: appRoot, appRoot, items: [], me: null, last });
  assert.deepEqual(home.filter((x) => x.current).map((x) => x.cat), ['flylogg']);
  const under = home.find((x) => x.cat === 'flylogg');
  assert.deepEqual(under.groups.flatMap((g) => g.items.map((i) => i.url)), ['https://app.example.invalid/flylogg/#/turer']);
  assert.deepEqual(under.groups.flatMap((g) => g.items.map((i) => i.ico)), ['sok'], 'samme ikon som inne i delen');
  // Annet opphav eller ukjent del godtas ikke
  store.set('hn.del', JSON.stringify({ id: 'flylogg', root: 'https://annen.example.invalid/flylogg/', items }));
  assert.equal(lastPart(appRoot, ss), null);
  store.set('hn.del', JSON.stringify({ id: 'ukjent', root: 'https://app.example.invalid/x/', items }));
  assert.equal(lastPart(appRoot, ss), null);
  store.set('hn.del', '{ikke json');
  assert.equal(lastPart(appRoot, ss), null);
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

  // En del med noe som ikke er lagret, spør først. Vil personen bli, slettes ingenting og man blir på siden.
  const { mayLogout } = await import('../../public/shell/v1/local.js');
  store.set('hn.lokalt.flylogg', JSON.stringify({ ls: ['flylogg.localOwner'] })); store.set('flylogg.localOwner', 'u3');
  let svar = false, spurt = 0, stopped = false;
  const env2 = { ...env, Element: El, location: { href: 'https://app.example.invalid/flylogg/' }, hnLeaveChecks: [() => { spurt++; return svar; }] };
  let h2 = null; guardLogout({ addEventListener: (_, fn) => { h2 = fn; } }, env2);
  h2({ target: new El('/cdn-cgi/access/logout'), preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
  await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(spurt, 1);
  assert.equal(stopped, true);
  assert.equal(store.get('flylogg.localOwner'), 'u3');
  assert.equal(env2.location.href, 'https://app.example.invalid/flylogg/');
  svar = undefined;
  h2({ target: new El('/cdn-cgi/access/logout'), preventDefault() {}, stopImmediatePropagation() {} });
  await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(store.has('flylogg.localOwner'), false);
  assert.equal(env2.location.href, 'https://app.example.invalid/cdn-cgi/access/logout');
  // En feil i en del stopper ikke utloggingen
  assert.equal(mayLogout({ hnLeaveChecks: [() => { throw new Error('x'); }] }), true);
  assert.equal(mayLogout({}), true);
});

test('søket i Felles: vinduet over siden, i alle delene personen har', async () => {
  const { searchParts } = await import('../../public/shell/v1/shell.js');
  assert.deepEqual(searchParts({ sites: ['status', 'flylogg', 'ukjent'] }).map((p) => p.id), ['flylogg', 'status']);
  assert.deepEqual(searchParts(null), []);
  const { hitHref, mergeHits, searchMessage } = await import('../../public/shell/v1/search.js');
  // En del som ikke svarte, gir ikke «Ingen treff»
  const ok = { part: 'vaeret', name: 'Været', body: { v: 1, hits: [] } }, down = { part: 'flylogg', name: 'Flylogg', body: null };
  assert.equal(searchMessage('ab', [], [ok]), 'Ingen treff på «ab».');
  assert.equal(searchMessage('ab', [], [ok, down]), 'Ingen treff på «ab». Flylogg svarte ikke nå, prøv igjen om litt.');
  assert.equal(searchMessage('ab', [], [down]), 'Søket svarer ikke nå. Prøv igjen om litt.');
  assert.equal(searchMessage('ab', [{}], [ok]), '');
  assert.equal(searchMessage('ab', [{}], [ok, down]), 'Flylogg svarte ikke nå, prøv igjen om litt.');
  const app = new URL('https://app.example.invalid/');
  assert.equal(hitHref(app, 'flylogg', '#/tur/1'), 'https://app.example.invalid/flylogg/#/tur/1');
  assert.equal(hitHref(app, 'vaeret', 'stasjon/7'), 'https://app.example.invalid/vaeret/stasjon/7');
  for (const bad of ['https://example.invalid/', '//example.invalid/', '/vaeret/', '\\x', '../konto/', 'a/../../b', 'javascript:alert(1)', '', null]) {
    assert.equal(hitHref(app, 'flylogg', bad), '', String(bad));
  }
  const many = Array.from({ length: 12 }, (_, i) => ({ label: `Tur ${i}`, href: `#/tur/${i}` }));
  const hits = mergeHits(app, [
    { part: 'flylogg', name: 'Flylogg', body: { v: 1, hits: many } },
    { part: 'vaeret', name: 'Været', body: null },
    { part: 'status', name: 'Status', body: { v: 2, hits: many } },
    { part: 'vaeret', name: 'Været', body: { v: 1, hits: [{ label: 'Prøvetopp', sub: 'Stasjon', href: 'stasjon/1' }, { label: '', href: 'x' }, { label: 'Ut', href: '//x' }] } },
  ]);
  assert.equal(hits.filter((x) => x.part === 'flylogg').length, 8, 'høyst 8 per del');
  assert.deepEqual(hits.at(-1), { part: 'vaeret', name: 'Været', label: 'Prøvetopp', sub: 'Stasjon', href: 'https://app.example.invalid/vaeret/stasjon/1' });
  assert.equal(hits.length, 9);
  const src = readFileSync(new URL('../../public/shell/v1/shell.js', import.meta.url), 'utf8');
  assert.match(src, /closest\('a\[data-hn-search\]'\)/, 'Søk-lenken åpner vinduet i stedet for å gå til forsiden');
  assert.match(src, /if \(!ok\) location\.href = a\.href/, 'reserven er søkesiden');
});

test('med hintet om innlogging tegnes menyen uten «Logg inn» til Konto svarer, og fanen husker bare det menyen trenger', async () => {
  const { hinted, slimMe } = await import('../../public/shell/v1/shell.js');
  assert.equal(hinted('a=1; hn_innlogget=1; hn_visning=dark'), true);
  assert.equal(hinted('hn_innlogget='), false);
  assert.equal(hinted('xhn_innlogget=1'), false);
  assert.equal(hinted(''), false);
  assert.deepEqual(slimMe({ ok: true, name: 'Test Pilot', email: 'x@example.invalid', level: { id: 'admin', name: 'Admin', extra: 1 }, admin: true, sites: ['flylogg', 3], token: 'hemmelig' }),
    { ok: true, name: 'Test Pilot', level: { id: 'admin', name: 'Admin' }, admin: true, sites: ['flylogg'] });
  assert.equal(slimMe(null), null);
  assert.equal(slimMe({ ok: false }), null);
  // Mens svaret er på vei: tom plass i stedet for «Logg inn» og «Ikke innlogget»
  const src = readFileSync(new URL('../../public/shell/v1/shell.js', import.meta.url), 'utf8');
  assert.match(src, /else if \(pending\) \{/);
  assert.match(src, /if \(pending\) \{ card\.classList\.add\('hn-pending'\)/);
  // Utloggingen glemmer det fanen husker
  const ss = new Map([['hn.me', '{}'], ['hn.del', '{}'], ['hn.menyer', '{}']]);
  const { clearLocalData } = await import('../../public/shell/v1/local.js');
  await clearLocalData({ localStorage: { length: 0, key: () => null }, sessionStorage: { removeItem: (k) => ss.delete(k) } });
  assert.equal(ss.has('hn.me'), false);
  assert.equal(ss.has('hn.del'), false);
  assert.equal(ss.has('hn.menyer'), false, 'menyene fra delene til forrige person');
});

test('Tokener fra den samlede siden går til /konto/tokener på delens egen adresse, som ikke sendes tilbake', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../public/konto.js', import.meta.url), 'utf8');
  assert.ok(src.includes('${own}/konto/tokener'));
  assert.ok(!src.includes('/konto/#tokener'));
});

test('Admin › I delene lenker til Flyloggs egen adresse med ?egen, så forsiden ikke sender tilbake til den samlede siden', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../public/konto.js', import.meta.url), 'utf8');
  const admin = src.slice(src.indexOf('const PART_ADMIN'), src.indexOf('];', src.indexOf('const PART_ADMIN')));
  const flylogg = admin.split('\n').filter((l) => l.includes("site: 'flylogg'"));
  assert.ok(flylogg.length > 0);
  for (const l of flylogg) assert.match(l, /path: '\?egen#\//);
});

test('under app: delene er kategorier med sidene sine, og foldingen huskes', async () => {
  const { buildMenu, cleanItems, isFolded, cachedMenus } = await import('../../public/shell/v1/shell.js');
  const appRoot = new URL('https://app.example.invalid/');
  const items = cleanItems([{ id: 'turer', label: 'Turer', href: '#/turer' }]);
  const menus = { vaeret: cleanItems([{ id: 'kart', label: 'Kart', href: '#/kart' }, { id: 'sok', label: 'Søk', href: 'sok' }]),
    status: cleanItems([{ id: 'oversikt', label: 'Oversikt', href: '#/' }]) };
  const me = { sites: ['vaeret', 'flylogg', 'status', 'kunnskap'] };
  const m = buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me, menus });
  assert.deepEqual(m.filter((x) => x.cat).map((x) => x.cat), ['vaeret', 'flylogg', 'kunnskap', 'status'], 'Status sist');
  const vaeret = m.find((x) => x.cat === 'vaeret');
  assert.deepEqual(vaeret.groups[0].items.map((i) => i.url), ['https://app.example.invalid/vaeret/#/kart'], 'adressene under delen, uten delens søk');
  assert.equal(vaeret.open, true);
  assert.equal(m.find((x) => x.cat === 'status').open, false, 'Status er foldet fra start');
  assert.equal(m.find((x) => x.cat === 'kunnskap').open, false, 'uten meny: bare navnet');
  const m2 = buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me, menus, folded: { vaeret: true, status: false } });
  assert.equal(m2.find((x) => x.cat === 'vaeret').open, false);
  assert.equal(m2.find((x) => x.cat === 'status').open, true);
  assert.equal(isFolded('status', 'status', {}), false);
  // Lagrede menyer: bare kjente deler og punkter som ser ut som menyen
  const store = new Map([['hn.menyer', JSON.stringify({ vaeret: [{ label: 'Kart', href: '#/kart' }, { label: 'Ut', href: 'https://x.invalid/' }], ukjent: [] })]]);
  const got = cachedMenus({ getItem: (k) => store.get(k) ?? null });
  assert.deepEqual(Object.keys(got), ['vaeret']);
  assert.deepEqual(got.vaeret.map((i) => i.label), ['Kart']);
  const src = readFileSync(new URL('../../public/shell/v1/shell.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /partPicker|partSwitch/, 'ingen velger eller bryter lenger');
});

test('svaret siden deler med menyen (opts.me): ukjent innlogging blir aldri «Logg inn»', async () => {
  const { sharedMe } = await import('../../public/shell/v1/shell.js');
  const me = { ok: true, name: 'Prøve', sites: ['vaeret'] };
  assert.deepEqual(await sharedMe(Promise.resolve({ me, known: true })), { me, known: true });
  assert.deepEqual(await sharedMe({ me: null, known: true }), { me: null, known: true });
  assert.deepEqual(await sharedMe({ me: null, known: false }), { me: null, known: false });
  assert.deepEqual(await sharedMe({ me: { ok: false }, known: true }), { me: null, known: true });
  assert.deepEqual(await sharedMe(Promise.reject(new Error('nede'))), { me: null, known: false });
  assert.deepEqual(await sharedMe(null), { me: null, known: false });
});

test('toppfeltet utlogget har plass på 320 px: bytteren ruller i seg selv, og de minste mobilene får tettere felt', () => {
  const css = readFileSync(new URL('../../public/shell/v1/shell.css', import.meta.url), 'utf8');
  assert.match(css, /:not\(\.hn-has-side\) \.hn-switch \{ flex: 0 1 auto; min-width: 0; overflow-x: auto;/);
  assert.match(css, /@media \(max-width: 400px\)/);
});

test('«Hopp til innholdet» legges først når siden ikke har sin egen, og hoppet endrer ikke adressen', async () => {
  const { skipLink } = await import('../../public/shell/v1/shell.js');
  const el = (tag) => ({ tag, attrs: {}, classList: { add(c) { this.v = c; } }, listeners: {}, hasAttribute(k) { return k in this.attrs; },
    addEventListener(t, f) { this.listeners[t] = f; }, getClientRects: () => [1], focus() { this.focused = true; }, scrollIntoView() {} });
  const main = el('main'); const prepended = [];
  const doc = (existing) => ({ querySelector: () => existing, querySelectorAll: () => [main], createElement: el, body: { prepend: (a) => prepended.push(a) } });
  assert.equal(skipLink(doc({})), null, 'siden har sin egen');
  const a = skipLink(doc(null));
  assert.equal(prepended[0], a);
  assert.equal(a.className, 'hn-skip');
  assert.equal(a.textContent, 'Hopp til innholdet');
  let prevented = false;
  a.listeners.click({ preventDefault: () => { prevented = true; } });
  assert.ok(prevented, 'adressen (#/…) blir stående');
  assert.ok(main.focused);
  assert.equal(main.tabIndex, -1);
});

test('teksten i menyen er minst 11 px, og bunnmenyen 12 px', () => {
  const css = readFileSync(new URL('../../public/shell/v1/shell.css', import.meta.url), 'utf8');
  for (const m of css.matchAll(/font(?:-size)?:[^;]*?\b(\d+(?:\.\d+)?)px/g)) {
    if (/hn-dot|hn-ico/.test(css.slice(css.lastIndexOf('\n', m.index), m.index))) continue;
    assert.ok(+m[1] >= 11, `for liten skrift: ${m[0]}`);
  }
  assert.match(css, /\.hn-skip:focus \{ transform: none; \}/);
});

test('«Hopp til innholdet» peker på main, som får en id om den mangler', async () => {
  const { skipLink } = await import('../../public/shell/v1/shell.js');
  const el = (tag) => ({ tag, id: '', attrs: {}, classList: { add() {} }, hasAttribute: () => false, addEventListener() {}, getClientRects: () => [1] });
  const main = el('main');
  const a = skipLink({ querySelector: () => null, querySelectorAll: () => [main], createElement: el, body: { prepend() {} } });
  assert.equal(main.id, 'hn-innhold');
  assert.equal(a.href, '#hn-innhold');
  const view = { ...el('main'), id: 'view' };
  assert.equal(skipLink({ querySelector: () => null, querySelectorAll: () => [view], createElement: el, body: { prepend() {} } }).href, '#view');
});

test('Mer på mobil: bare én kategori åpen, den man står i først', async () => {
  const { buildMenu, cleanItems, sheetOpen } = await import('../../public/shell/v1/shell.js');
  const appRoot = new URL('https://app.example.invalid/');
  const items = cleanItems([{ id: 'turer', label: 'Turer', href: '#/turer' }]);
  const menus = { vaeret: cleanItems([{ id: 'kart', label: 'Kart', href: '#/kart' }]) };
  const me = { sites: ['vaeret', 'flylogg', 'status'] };
  const m = buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me, menus });
  assert.equal(m.find((x) => x.cat === 'vaeret').open && m.find((x) => x.cat === 'flylogg').open, true, 'begge lagret som åpne');
  assert.equal(sheetOpen(m), 'flylogg', 'delen man står i');
  const m2 = buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me, menus, folded: { flylogg: true } });
  assert.equal(sheetOpen(m2), 'vaeret', 'ellers den første åpne');
  assert.equal(sheetOpen(buildMenu({ part: 'flylogg', root: new URL('flylogg/', appRoot), appRoot, items, me, menus, folded: { flylogg: true, vaeret: true } })), null);
  const css = readFileSync(new URL('../../public/shell/v1/shell.css', import.meta.url), 'utf8');
  assert.match(css, /\.hn-sheet:not\(\[hidden\]\)[^}]*100dvh[^}]*safe-area-inset-top/, 'arket regnes fra den synlige flaten');
});

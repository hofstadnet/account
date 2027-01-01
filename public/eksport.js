// «Last ned alt ditt» på Konto › Innstillinger: alt sidene har om deg i én ZIP, laget i nettleseren.
//
// - konto/konto.json: alt Konto har om deg (GET api/konto/eksport): navn, nivå, sider, unntak, valgene som følger deg
//   mellom enhetene (også favorittene i Været), tokenene (uten selve tokenene) og loggen over endringer på kontoen.
// - <del>/…: hver del leverer sine egne data (api/produkt/v1/eksport, kontrakten i hofstadnet/app docs/produkt.md).
//   Små filer står i svaret, og store (sporene) hentes én og én, høyst fire samtidig, så verken Workeren eller
//   nettleseren må holde alt i minnet på én gang.
// - LESMEG.txt: hva som er med, formatene, og hva som ikke kom med.
//
// Bare adresser på samme opprinnelse hentes (CSP connect-src 'self'). På den samlede siden (app.hofstad.net) er alle
// delene der under /<del>/. På en dels egen adresse er bare den delen med, og LESMEG.txt sier hvor resten hentes.

import { makeZip } from './zip.js';

export const PARTS = {
  flylogg: { name: 'Flylogg', seg: 'flylogg', own: 'https://flights.hofstad.net' },
  vaeret: { name: 'Været', seg: 'vaeret', own: 'https://wx.hofstad.net' },
  status: { name: 'Status', seg: 'status', own: 'https://status.hofstad.net' },
  kunnskap: { name: 'Kunnskap', seg: 'kunnskap', own: 'https://app.hofstad.net/kunnskap' },
};
// Det delene uten egne data om deg sier i LESMEG.txt
const NOTHING = {
  vaeret: 'Været har ingen varsler i nettleseren for deg (det eneste Været lagrer om deg selv). Favorittene, området i Flyvær og valget om varsler står i konto/konto.json under prefs.vaeret.',
  status: 'Status lagrer ingenting om deg selv.',
  kunnskap: 'Kunnskap lagrer ingenting om deg selv.',
};
const MAX_FILE = 50 * 1024 * 1024, PARALLEL = 4, TIMEOUT = 60000;
const PATH = /^(?!\/)(?!.*\.\.)[^<>:*?"|\\\u0000-\u001f]{1,200}$/;

/** Er stien trygg å legge i arkivet (relativ, uten .. og rare tegn)? */
export const safePath = (p) => typeof p === 'string' && PATH.test(p);

async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!r.ok) throw Object.assign(new Error(`Feil ${r.status || 'ved innlogging'}`), { status: r.status });
  return r.json();
}

async function getBytes(fetchFn, url) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetchFn(url, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal: ctl?.signal });
    if (!r.ok) throw new Error(`Feil ${r.status || 'ved innlogging'}`);
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length > MAX_FILE) throw new Error('for stor');
    return b;
  } finally { if (timer) clearTimeout(timer); }
}

/** Kjører fn på alle elementene, høyst n samtidig. */
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

const day = (d) => d.toISOString().slice(0, 10);

/**
 * Henter alt og lager ZIP-en. me: svaret fra api/konto/me. where: { base, onApp, part, origin }.
 * Gir { blob, name, summary }. onProgress(tekst) sier hvor langt det har kommet.
 */
export async function collect(me, where, { fetchFn = fetch, onProgress = () => {}, now = new Date() } = {}) {
  const enc = new TextEncoder(), files = [], notes = [], missing = [];
  const add = (name, data) => files.push({ name, data: typeof data === 'string' ? enc.encode(data) : data });
  onProgress('Henter kontoen …');
  const konto = await getJson(fetchFn, `${where.base}/api/konto/eksport`);
  delete konto.ok;
  add('konto/konto.json', JSON.stringify(konto, null, 2));

  const mine = Object.keys(PARTS).filter((s) => me.sites.includes(s));
  const reach = where.onApp ? mine : mine.filter((s) => s === where.part);
  const elsewhere = mine.filter((s) => !reach.includes(s));
  const done = [];
  for (const site of reach) {
    const p = PARTS[site], prefix = where.onApp ? `/${p.seg}/` : `${where.base}/`;
    onProgress(`Henter ${p.name} …`);
    let m;
    try { m = await getJson(fetchFn, `${prefix}api/produkt/v1/eksport`); } catch (e) {
      if (e.status === 404 && NOTHING[site]) { notes.push(`${p.name}: ${NOTHING[site]}`); continue; }
      missing.push(`${p.name}: kunne ikke hentes (${e.message}). Prøv igjen senere.`); continue;
    }
    const list = Array.isArray(m?.files) ? m.files.filter((f) => safePath(f?.path)) : [];
    if (!list.length) { notes.push(`${p.name}: ${NOTHING[site] || 'ingen data om deg.'}`); continue; }
    const dir = `${p.seg}/`;
    if (typeof m.readme === 'string' && m.readme) add(`${dir}LESMEG.txt`, m.readme.replace(/\r?\n/g, '\r\n'));
    const big = [];
    for (const f of list) {
      if (f.json !== undefined) add(dir + f.path, JSON.stringify(f.json, null, 2));
      else if (typeof f.text === 'string') add(dir + f.path, f.text);
      else if (typeof f.href === 'string') big.push(f);
    }
    let got = 0;
    const failed = [];
    await pool(big, PARALLEL, async (f) => {
      const url = new URL(f.href, new URL(prefix, where.origin));
      if (url.origin !== where.origin) { failed.push(f.path); return; }
      try { add(dir + f.path, await getBytes(fetchFn, url.pathname + url.search)); got++; } catch { failed.push(f.path); }
      onProgress(`Henter ${p.name}: ${got + failed.length} av ${big.length} filer …`);
    });
    done.push(`${p.name}: ${list.length - failed.length} av ${list.length} filer${failed.length ? `, ${failed.length} kunne ikke hentes` : ''}.`);
    if (failed.length) missing.push(`${p.name}: disse filene kom ikke med, prøv igjen:\r\n  ${failed.sort().join('\r\n  ')}`);
  }
  for (const site of elsewhere) {
    const p = PARTS[site];
    if (NOTHING[site]) notes.push(`${p.name}: ${NOTHING[site]}`);
    else missing.push(`${p.name}: hentes ikke herfra. Åpne app.hofstad.net/konto/ for alt samlet, eller ${p.own}/konto/.`);
  }

  const readme = [
    `Alt ditt fra hofstad.net, lastet ned ${day(now)}.`,
    '',
    'konto/konto.json  Kontoen din (JSON): navn, nivå, sidene du har, unntak, valgene som følger deg mellom enhetene,',
    '                  tokenene (navn og datoer, aldri selve tokenet) og loggen over endringer på kontoen din.',
    ...done.map((x) => `Med: ${x}`),
    ...notes,
    '',
    'Bare dine egne data er med. Ingen andres turer eller navn, og ingen tokener, passord eller nøkler.',
    'JSON og CSV kan åpnes i de fleste programmer. Sporene er IGC, GPX eller KML og kan lastes opp i andre flylogger.',
    ...(missing.length ? ['', 'UFULLSTENDIG:', ...missing] : []),
    '',
    'Personvern: https://app.hofstad.net/personvern/',
  ].join('\r\n');
  files.unshift({ name: 'LESMEG.txt', data: enc.encode(readme) });
  onProgress('Pakker …');
  const blob = await makeZip(files, { now });
  return { blob, name: `hofstadnet-alt-ditt-${day(now)}.zip`, summary: { files: files.length, done, notes, missing, bytes: blob.size } };
}

// «Last ned alt ditt» (public/eksport.js og public/zip.js): arkivet leses av en vanlig ZIP-leser, bare egne filer og
// trygge stier kommer med, og det som ikke kunne hentes, står i LESMEG.txt. Oppdiktede data og adresser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, makeZip } from '../../public/zip.js';
import { collect, safePath } from '../../public/eksport.js';

// Leser arkivet med Pythons zipfile (en uavhengig leser): navn og innhold, og sjekker CRC
function unzip(buf) {
  const dir = mkdtempSync(join(tmpdir(), 'zip-')), f = join(dir, 'a.zip');
  writeFileSync(f, buf);
  const py = 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({i.filename:[i.compress_type,z.read(i).decode("latin1")] for i in z.infolist()}))';
  return JSON.parse(execFileSync('python3', ['-I', '-c', py, f]).toString());
}

test('crc32 som i ZIP', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('makeZip: lesbart arkiv, komprimert når det lønner seg, UTF-8-navn', async () => {
  const big = 'B1200006110000N01010000EA0082000820\r\n'.repeat(200);
  const blob = await makeZip([{ name: 'LESMEG.txt', data: 'hei' }, { name: 'flylogg/spor/2026-06-01_Prøvetoppen.igc', data: big },
    { name: 'bin', data: new Uint8Array([0, 255, 1]) }]);
  const z = unzip(Buffer.from(await blob.arrayBuffer()));
  assert.equal(z['LESMEG.txt'][1], 'hei');
  assert.equal(z['LESMEG.txt'][0], 0, 'små filer lagres som de er');
  assert.equal(z['flylogg/spor/2026-06-01_Prøvetoppen.igc'][0], 8, 'spor komprimeres');
  assert.equal(z['flylogg/spor/2026-06-01_Prøvetoppen.igc'][1], big);
  assert.equal(z.bin[1], '\u0000\u00ff\u0001');
  assert.ok(blob.size < big.length / 3);
});

test('safePath: bare relative stier uten ..', () => {
  for (const p of ['spor/a.igc', 'flylogg.json', 'a b/c-d_e.gpx']) assert.ok(safePath(p), p);
  for (const p of ['/etc/passwd', '../x', 'a/../b', 'a\\b', 'c:x', '', 'a<b', 'x'.repeat(201), null]) assert.ok(!safePath(p), String(p));
});

const ORIGIN = 'https://app.example.invalid';
function fakeFetch(routes, seen = []) {
  return async (url) => {
    seen.push(String(url));
    const r = routes[String(url)];
    if (r === undefined) return new Response('{"error":"fant ikke"}', { status: 404 });
    if (r instanceof Response) return r;
    return typeof r === 'string' ? new Response(r) : Response.json(r);
  };
}
const KONTO = { ok: true, format: 'konto-eksport', v: 1, person: { id: 'p1', name: 'Test Pilot' }, prefs: { vaeret: { favorites: { v: ['s1'] } } } };
const FLYLOGG = { v: 1, part: 'flylogg', readme: 'Flylogg.\nAndre linje', files: [
  { path: 'flylogg.json', json: { flights: [{ id: 't1' }] } }, { path: 'turer.csv', text: 'dato\r\n2026-06-01' },
  { path: 'spor/2026-06-01_a.igc', href: 'api/produkt/v1/eksport/spor/t1' }, { path: 'spor/2026-06-02_b.igc', href: 'api/produkt/v1/eksport/spor/t2' },
  { path: '../ut.txt', text: 'skal ikke med' }, { path: 'spor/fremmed.igc', href: 'https://annen.example.invalid/x' }] };

test('collect på den samlede siden: alle delene, sporene én og én, og det som manglet står i LESMEG.txt', async () => {
  const seen = [];
  const fetchFn = fakeFetch({
    '/vaeret/api/konto/eksport': KONTO, '/flylogg/api/produkt/v1/eksport': FLYLOGG,
    '/flylogg/api/produkt/v1/eksport/spor/t1': 'IGC-1',
    '/flylogg/api/produkt/v1/eksport/spor/t2': new Response('feil', { status: 500 }),
  }, seen);
  const me = { sites: ['flylogg', 'vaeret', 'status'] };
  const r = await collect(me, { base: '/vaeret', onApp: true, part: 'vaeret', origin: ORIGIN }, { fetchFn, now: new Date('2026-12-29T10:00:00Z') });
  assert.equal(r.name, 'hofstadnet-alt-ditt-2026-12-29.zip');
  const z = unzip(Buffer.from(await r.blob.arrayBuffer()));
  assert.deepEqual(Object.keys(z).sort(), ['LESMEG.txt', 'flylogg/LESMEG.txt', 'flylogg/flylogg.json', 'flylogg/spor/2026-06-01_a.igc', 'flylogg/turer.csv', 'konto/konto.json']);
  assert.equal(JSON.parse(z['konto/konto.json'][1]).ok, undefined);
  assert.equal(z['flylogg/spor/2026-06-01_a.igc'][1], 'IGC-1');
  assert.equal(z['flylogg/LESMEG.txt'][1], 'Flylogg.\r\nAndre linje');
  const les = Buffer.from(z['LESMEG.txt'][1], 'latin1').toString('utf8');
  assert.match(les, /UFULLSTENDIG/);
  assert.match(les, /spor\/2026-06-02_b\.igc/);
  assert.match(les, /spor\/fremmed\.igc/);
  assert.match(les, /Været har ingen varsler i nettleseren for deg/);
  assert.ok(!seen.some((u) => u.includes('annen.example.invalid')), 'ingen kall til andre opprinnelser');
  assert.ok(!seen.some((u) => u.includes('ut.txt')));
});

test('collect på en dels egen adresse: bare den delen, og veien til resten', async () => {
  const fetchFn = fakeFetch({ '/api/konto/eksport': KONTO });
  const r = await collect({ sites: ['flylogg', 'vaeret'] }, { base: '', onApp: false, part: 'vaeret', origin: 'https://wx.example.invalid' }, { fetchFn });
  const z = unzip(Buffer.from(await r.blob.arrayBuffer()));
  assert.deepEqual(Object.keys(z).sort(), ['LESMEG.txt', 'konto/konto.json']);
  const les = Buffer.from(z['LESMEG.txt'][1], 'latin1').toString('utf8');
  assert.match(les, /app\.hofstad\.net\/konto\//);
  assert.match(les, /Været har ingen varsler/);
});

test('collect: uten Konto ingen fil', async () => {
  await assert.rejects(collect({ sites: [] }, { base: '', onApp: false, part: null, origin: ORIGIN }, { fetchFn: fakeFetch({}) }));
});

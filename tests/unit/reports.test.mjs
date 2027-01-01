// «Meld fra»: lagring, grenser, Admin-lista og rydding. Oppdiktede adresser på example.invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeD1 } from '../support/d1.mjs';
import { handle } from '../../src/http.js';
import { cleanUrl, parseImage, cleanReports, PER_DAY, IMAGE_DAYS, REPORT_DAYS } from '../../src/reports.js';
import { browserName } from '../../public/shell/v1/report.js';

const OWNER = 'eier@example.invalid';
const OLA = 'ola@example.invalid';
const env = () => ({ ACCOUNT_DB: fakeD1(), OWNER_EMAIL: OWNER, OWNER_NAME: 'Eier' });
const req = (path, { method = 'GET', body, origin = 'https://flights.example.invalid' } = {}) => new Request(origin + path, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: body === undefined ? { 'Sec-Fetch-Site': 'same-origin' } : { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Origin: origin },
});
const call = async (e, email, path, opts = {}) => {
  const r = await handle(req(path, opts), e, { email, site: opts.site || 'flylogg' }, opts.now);
  return { status: r.status, body: r.headers.get('Content-Type')?.includes('json') ? await r.json() : r, headers: r.headers };
};
// En liten JPEG (bare starten betyr noe for sjekken) som data-adresse, fylt opp til ønsket størrelse
// Et ekte, lite bilde (tests/fixtures/metaclean), fylt opp med kommentarer til ønsket størrelse. Kommentarene vaskes bort.
const FIX = readFileSync(new URL('../fixtures/metaclean/test.jpg', import.meta.url));
const jpeg = (pad = 100) => {
  const parts = [FIX.subarray(0, 2)];
  for (let left = pad; left > 0; left -= 60000) { const n = Math.min(60000, left); parts.push(Buffer.from([0xff, 0xfe, (n + 2) >> 8, (n + 2) & 0xff]), Buffer.alloc(n, 7)); }
  return `data:image/jpeg;base64,${Buffer.concat([...parts, FIX.subarray(2)]).toString('base64')}`;
};

async function withOla(e) {
  const r = await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: OLA, name: 'Ola', level: 'basic', sites: ['flylogg'] } });
  return r.body.id;
}

test('en innlogget sender melding med skjermbilde, og Admin ser den med navnet', async () => {
  const e = env();
  await withOla(e);
  const big = jpeg(300_000);
  const s = await call(e, OLA, '/api/konto/meld', { method: 'POST', body: {
    kind: 'feil', text: '  Lagre virker ikke  ', url: 'https://app.hofstad.net/flylogg/?q=hemmelig#/tur/5', part: 'flylogg',
    view: '390×844', browser: 'Safari på iOS', theme: 'dark', image: big } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.match(s.body.id, /^m[a-f0-9]{14}$/);
  // Ola kan ikke lese meldingene
  assert.equal((await call(e, OLA, '/api/konto/admin/meldinger')).status, 403);
  const l = await call(e, OWNER, '/api/konto/admin/meldinger');
  assert.equal(l.status, 200);
  assert.equal(l.body.counts.ny, 1);
  const m = l.body.reports[0];
  assert.equal(m.text, 'Lagre virker ikke');
  assert.equal(m.person.name, 'Ola');
  assert.equal(m.url, 'https://app.hofstad.net/flylogg/#/tur/5', 'spørrestrengen tas bort');
  assert.equal(m.site, 'flylogg'); assert.equal(m.image, true); assert.equal(m.kind, 'feil');
  // Bildet leveres som JPEG, bare til Admin
  const img = await call(e, OWNER, `/api/konto/admin/meldinger/${m.id}/bilde`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('Content-Type'), 'image/jpeg');
  const bytes = new Uint8Array(await img.body.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xff, 0xd8, 0xff]);
  assert.equal((await call(e, OLA, `/api/konto/admin/meldinger/${m.id}/bilde`)).status, 403);
  // Antallet nye står i svaret på me for Admin, ikke for andre
  assert.equal((await call(e, OWNER, '/api/konto/me')).body.reports, 1);
  assert.equal((await call(e, OLA, '/api/konto/me')).body.reports, undefined);
  // Status og sletting
  assert.equal((await call(e, OWNER, `/api/konto/admin/meldinger/${m.id}`, { method: 'PATCH', body: { status: 'løst' } })).status, 200);
  assert.equal((await call(e, OWNER, `/api/konto/admin/meldinger/${m.id}`, { method: 'PATCH', body: { status: 'borte' } })).status, 400);
  assert.equal((await call(e, OWNER, '/api/konto/admin/meldinger?status=ny')).body.reports.length, 0);
  assert.equal((await call(e, OWNER, '/api/konto/me')).body.reports, 0);
  assert.equal((await call(e, OWNER, `/api/konto/admin/meldinger/${m.id}`, { method: 'DELETE' })).status, 200);
  assert.equal(e.ACCOUNT_DB.raw.prepare('SELECT COUNT(*) AS n FROM report_images').get().n, 0);
});

test('meldingen må ha tekst, bildet må være JPEG eller PNG, og det er en grense per døgn', async () => {
  const e = env();
  await withOla(e);
  assert.equal((await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: '   ' } })).status, 400);
  assert.equal((await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'x', image: 'data:image/jpeg;base64,PHN2Zz4=' } })).status, 400);
  assert.equal((await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'x', image: 'data:image/svg+xml;base64,PHN2Zz4=' } })).status, 400);
  assert.equal(parseImage(null), null);
  assert.equal(parseImage(jpeg()).type, 'image/jpeg');
  assert.ok(parseImage(`data:image/png;base64,${readFileSync(new URL('../fixtures/metaclean/test.png', import.meta.url)).toString('base64')}`).type === 'image/png');
  // Bare starten av en JPEG er ikke et bilde
  assert.ok(parseImage(`data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2]).toString('base64')}`).error);
  // Det som lagres, er vasket
  assert.ok(!Buffer.from(parseImage(jpeg()).data).includes('Test Fotograf'));
  // Ukjent type blir «annet», og teksten kappes
  const r = await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'a'.repeat(5000), kind: 'tull' } });
  assert.equal(r.status, 200);
  const row = e.ACCOUNT_DB.raw.prepare('SELECT kind, length(text) AS n FROM reports').get();
  assert.equal(row.kind, 'annet'); assert.equal(row.n, 4000);
  for (let i = 1; i < PER_DAY; i++) assert.equal((await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: `nr ${i}` } })).status, 200);
  assert.equal((await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'en for mye' } })).status, 429);
  // Uten tilgang til siden: ingen melding
  assert.equal((await call(e, 'ukjent@example.invalid', '/api/konto/meld', { method: 'POST', body: { text: 'hei' } })).status, 403);
  // Skriving fra en annen side avvises
  const other = await handle(new Request('https://flights.example.invalid/api/konto/meld', { method: 'POST', body: '{"text":"hei"}',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' } }), e, { email: OLA, site: 'flylogg' });
  assert.equal(other.status, 403);
});

test('den samlede siden kan sende meldinger fra forsiden, og meldingen følger personen ved eksport og fjerning', async () => {
  const e = env();
  const id = await withOla(e);
  const a = await call(e, OLA, '/api/konto/meld', { method: 'POST', site: 'app', origin: 'https://app.example.invalid', body: { text: 'Forsiden er tom', part: 'app', image: jpeg() } });
  assert.equal(a.status, 200);
  assert.equal(e.ACCOUNT_DB.raw.prepare('SELECT site FROM reports').get().site, 'app');
  const x = await call(e, OLA, '/api/konto/eksport');
  assert.equal(x.body.reports.length, 1);
  assert.equal(x.body.reports[0].text, 'Forsiden er tom');
  assert.equal(JSON.stringify(x.body).includes('base64'), false, 'skjermbildet er ikke med i eksporten');
  assert.equal((await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal(e.ACCOUNT_DB.raw.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 0);
  assert.equal(e.ACCOUNT_DB.raw.prepare('SELECT COUNT(*) AS n FROM report_images').get().n, 0);
});

test('ryddingen tar skjermbildene etter 90 dager og meldingene etter ett år', async () => {
  const e = env();
  await withOla(e);
  const DAY = 86400000, now = Date.UTC(2027, 5, 1);
  await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'gammel', image: jpeg() }, now: now - (REPORT_DAYS + 1) * DAY });
  await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'midt', image: jpeg() }, now: now - (IMAGE_DAYS + 1) * DAY });
  await call(e, OLA, '/api/konto/meld', { method: 'POST', body: { text: 'ny', image: jpeg() }, now: now - DAY });
  await cleanReports(e.ACCOUNT_DB, now);
  const rows = e.ACCOUNT_DB.raw.prepare('SELECT text, image FROM reports ORDER BY at').all().map((r) => `${r.text}:${r.image}`);
  assert.deepEqual(rows, ['midt:0', 'ny:1']);
  assert.equal(e.ACCOUNT_DB.raw.prepare('SELECT COUNT(*) AS n FROM report_images').get().n, 1);
});

test('adressen mister spørrestrengen, og nettleseren beskrives kort', () => {
  assert.equal(cleanUrl('https://u:p@wx.hofstad.net/flyvaer?omr=1#x'), 'https://wx.hofstad.net/flyvaer#x');
  assert.equal(cleanUrl('javascript:alert(1)'), '');
  assert.equal(cleanUrl('ikke en adresse'), '');
  assert.equal(browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari på iOS');
  assert.equal(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'), 'Edge på Windows');
  assert.equal(browserName('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'), 'Chrome på Android');
});

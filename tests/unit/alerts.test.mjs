// Varsler i Konto (src/alerts.js, beslutning 0008): kategoriene fra delene personen har, av og på i delens
// innstillinger, uten å røre resten av verdien. Oppdiktede adresser på example.invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from '../support/d1.mjs';
import { handle } from '../../src/http.js';
import { prefsWith } from '../../src/prefs.js';
import { CATEGORIES } from '../../src/alerts.js';

const OWNER = 'eier@example.invalid';
const env = () => ({ ACCOUNT_DB: fakeD1(), OWNER_EMAIL: OWNER, OWNER_NAME: 'Eier' });
const req = (path, { method = 'GET', body, origin = 'https://flights.example.invalid' } = {}) => new Request(origin + path, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: body === undefined ? { 'Sec-Fetch-Site': 'same-origin' } : { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Origin: origin },
});
const call = async (e, email, path, opts = {}) => { const r = await handle(req(path, opts), e, { email, site: opts.site || 'flylogg' }); return { status: r.status, body: await r.json() }; };

test('kategoriene har unike id-er, og de som sender, er av fra start', () => {
  assert.equal(new Set(CATEGORIES.map((c) => c.id)).size, CATEGORIES.length);
  for (const c of CATEGORIES) {
    assert.match(c.id, /^[a-z]{2,20}$/);
    if (c.sends && c.key) assert.equal(c.default, false, `${c.id} krever samtykke`);
  }
});

test('eieren ser alle, en pilot bare delene sine og ingen e-post', async () => {
  const e = env();
  const o = await call(e, OWNER, '/api/konto/varsler');
  assert.equal(o.status, 200);
  assert.deepEqual(o.body.categories.map((c) => c.id), ['favoritt', 'utstyr', 'drift']);
  assert.ok(o.body.categories[0].channels.some((x) => x.id === 'epost'));
  assert.equal(o.body.categories[2].fixed, true);
  const kari = 'kari@example.invalid';
  await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: kari, level: 'basic', sites: ['vaeret'] } });
  const k = await call(e, kari, '/api/konto/varsler', { site: 'vaeret' });
  assert.deepEqual(k.body.categories.map((c) => c.id), ['favoritt']);
  assert.deepEqual(k.body.categories[0].channels.map((x) => x.id), ['push']);
  assert.equal(k.body.categories[0].on, false);
  // Utstyret i Flylogg og driften har hun ikke
  assert.equal((await call(e, kari, '/api/konto/varsler/utstyr', { site: 'vaeret', method: 'PUT', body: { on: false } })).status, 404);
  assert.equal((await call(e, kari, '/api/konto/varsler/drift', { site: 'vaeret', method: 'PUT', body: { on: false } })).status, 404);
});

test('av og på skrives i delens innstilling og beholder grensene, så jobben i delen ser det', async () => {
  const e = env();
  // Grensene er satt i Været (public/push.js), i Været sitt rom
  await call(e, OWNER, '/api/konto/prefs/fitAlert', { site: 'vaeret', method: 'PUT', body: { v: { on: false, wind: 4, gust: 7 } } });
  const on = await call(e, OWNER, '/api/konto/varsler/favoritt', { method: 'PUT', body: { on: true } });
  assert.equal(on.status, 200); assert.equal(on.body.on, true); assert.ok(on.body.at);
  const p = await call(e, OWNER, '/api/konto/prefs', { site: 'vaeret' });
  assert.deepEqual(p.body.prefs.fitAlert.v, { on: true, wind: 4, gust: 7 });
  const w = await prefsWith(e, 'vaeret', 'fitAlert');
  assert.equal(w.people[0].prefs.fitAlert.v.on, true);
  const list = await call(e, OWNER, '/api/konto/varsler');
  assert.equal(list.body.categories.find((c) => c.id === 'favoritt').on, true);
  // Utstyret bare vises, så det er på til det slås av, og lagres i Flylogg sitt rom
  assert.equal(list.body.categories.find((c) => c.id === 'utstyr').on, true);
  await call(e, OWNER, '/api/konto/varsler/utstyr', { method: 'PUT', body: { on: false } });
  assert.deepEqual((await call(e, OWNER, '/api/konto/prefs')).body.prefs.equipAlert.v, { on: false });
});

test('feil verdi, ukjent varsel, driften og skriving fra en annen side stoppes', async () => {
  const e = env();
  assert.equal((await call(e, OWNER, '/api/konto/varsler/favoritt', { method: 'PUT', body: { on: 'ja' } })).status, 400);
  assert.equal((await call(e, OWNER, '/api/konto/varsler/ukjent', { method: 'PUT', body: { on: true } })).status, 404);
  assert.equal((await call(e, OWNER, '/api/konto/varsler/drift', { method: 'PUT', body: { on: false } })).status, 400);
  const r = await handle(new Request('https://flights.example.invalid/api/konto/varsler/favoritt', {
    method: 'PUT', body: '{"on":true}', headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
  }), e, { email: OWNER, site: 'flylogg' });
  assert.equal(r.status, 403);
});

test('det som er aktuelt nå: bare kategoriene som er på, forfalt først', async () => {
  const { nowItems } = await import('../../public/varsler.js');
  const answers = [{ site: 'flylogg', items: [
    { id: 'a', category: 'utstyr', title: 'Sjekk av vingen', due: '2027-03-01', tone: 'warn' },
    { id: 'b', category: 'utstyr', title: 'Reserven', due: '2027-04-01', tone: 'bad' },
    { id: 'c', category: 'annet', title: 'Av', tone: 'bad' }] },
  { site: 'vaeret', items: [{ id: 'd', category: 'favoritt', title: 'Heia kan passe', due: '2027-01-02', tone: 'ok' }] }];
  const rows = nowItems(answers, new Set(['flylogg:utstyr', 'vaeret:favoritt']));
  assert.deepEqual(rows.map((r) => r.id), ['b', 'a', 'd']);
  assert.deepEqual(nowItems(answers, new Set(['vaeret:favoritt'])).map((r) => r.id), ['d']);
});

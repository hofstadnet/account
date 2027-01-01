// Konto: nivåer, unntak, tilgang per side, tokener og admin. Oppdiktede adresser på example.invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from '../support/d1.mjs';
import { effective, accessFor, emailHash, RIGHT } from '../../src/access.js';
import { DEFAULT_LEVELS } from '../../src/store.js';
import { checkToken } from '../../src/tokens.js';
import { handle } from '../../src/http.js';

const OWNER = 'eier@example.invalid';
const env = () => ({ ACCOUNT_DB: fakeD1(), OWNER_EMAIL: OWNER, OWNER_NAME: 'Eier' });
const req = (path, { method = 'GET', body, origin = 'https://flights.example.invalid' } = {}) => new Request(origin + path, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: body === undefined ? { 'Sec-Fetch-Site': 'same-origin' } : { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Origin: origin },
});
const call = async (e, email, path, opts = {}) => { const r = await handle(req(path, opts), e, { email, site: opts.site || 'flylogg' }); return { status: r.status, body: await r.json() }; };

test('nivået gir rettigheter, unntak legger til og tar bort', () => {
  const vip = { id: 'vip', rights: ['api', 'private', 'webcam'] };
  const e = effective(vip, ['vaeret'], [{ rkey: 'station:10042', allow: 0 }, { rkey: 'webcam', allow: 0 }]);
  assert.deepEqual(e.rights, ['api', 'private']);
  assert.deepEqual(e.deny, ['station:10042', 'webcam']);
  assert.deepEqual(e.sites, ['vaeret']);
  const basic = effective({ id: 'basic', rights: [] }, ['flylogg', 'ukjent'], [{ rkey: 'station:7', allow: 1 }]);
  assert.deepEqual(basic.rights, ['station:7']);
  assert.deepEqual(basic.sites, ['flylogg']);
  const admin = effective({ id: 'admin', rights: ['*'] }, []);
  assert.equal(admin.admin, true);
  assert.deepEqual(admin.sites, ['flylogg', 'vaeret', 'status', 'kunnskap']);
  assert.ok(admin.rights.includes('private'));
});

test('eieren er alltid Admin, andre trenger rad og kryss', async () => {
  const e = env();
  const o = await accessFor(e, OWNER, 'status');
  assert.equal(o.allowed, true); assert.equal(o.admin, true); assert.equal(o.owner, true);
  assert.equal((await accessFor(e, 'ukjent@example.invalid', 'flylogg')).allowed, false);
  assert.equal((await accessFor(e, OWNER, 'ukjent-side')).allowed, false);
  // Adressen lagres aldri, bare hash og hint
  const row = e.ACCOUNT_DB.raw.prepare('SELECT * FROM people').get();
  assert.equal(row.email_hash, await emailHash(OWNER));
  assert.ok(!JSON.stringify(row).includes(OWNER));
});

test('admin gir tilgang, endrer nivå og fjerner', async () => {
  const e = env(), ola = 'Ola@Example.invalid';
  const add = await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: ola, name: 'Ola', level: 'basic', sites: ['flylogg'] } });
  assert.equal(add.status, 200);
  assert.equal((await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: 'ola@example.invalid' } })).status, 409);
  let a = await accessFor(e, 'ola@example.invalid', 'flylogg');
  assert.equal(a.allowed, true); assert.equal(a.level.id, 'basic'); assert.deepEqual(a.rights, []);
  assert.equal((await accessFor(e, 'ola@example.invalid', 'vaeret')).allowed, false);
  // Ola kan ikke administrere
  assert.equal((await call(e, 'ola@example.invalid', '/api/konto/admin/people')).status, 403);
  // Høyere nivå og Været: nytt dukker opp med en gang
  const id = add.body.id;
  assert.equal((await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { level: 'premium', sites: ['flylogg', 'vaeret'], grants: [{ right: 'station:10042', allow: true }] } })).status, 200);
  a = await accessFor(e, 'ola@example.invalid', 'vaeret');
  assert.equal(a.allowed, true); assert.ok(a.rights.includes('api')); assert.ok(a.rights.includes('station:10042')); assert.ok(!a.rights.includes('private'));
  // Ukjent rettighet og Admin fra andre enn eieren avvises
  assert.equal((await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { grants: [{ right: '<script>', allow: true }] } })).status, 400);
  // Fjernet: ingen tilgang
  assert.equal((await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await accessFor(e, 'ola@example.invalid', 'flylogg')).allowed, false);
  // Loggen har ingen adresser
  const log = JSON.stringify(e.ACCOUNT_DB.raw.prepare('SELECT * FROM log').all()).toLowerCase();
  assert.ok(!log.includes('example.invalid'));
});

test('eieren kan ikke endres eller fjernes', async () => {
  const e = env();
  await accessFor(e, OWNER, 'flylogg');
  assert.equal((await call(e, OWNER, '/api/konto/admin/people/eier', { method: 'PATCH', body: { level: 'basic' } })).status, 400);
  assert.equal((await call(e, OWNER, '/api/konto/admin/people/eier', { method: 'DELETE' })).status, 400);
});

test('tokener: lages for egne sider, stopper når nivået eller siden tas bort', async () => {
  const e = env(), kari = 'kari@example.invalid';
  const { body: { id } } = await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: kari, level: 'basic', sites: ['vaeret'] } });
  // Basic har ikke API
  assert.equal((await call(e, kari, '/api/konto/tokens', { site: 'vaeret', method: 'POST', body: { name: 'PC', sites: ['vaeret'], days: 30 } })).status, 400);
  await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { level: 'premium' } });
  // Ikke for sider hun ikke har, og flere sider høyst 90 dager
  assert.equal((await call(e, kari, '/api/konto/tokens', { site: 'vaeret', method: 'POST', body: { name: 'PC', sites: ['flylogg'], days: 30 } })).status, 400);
  await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { sites: ['vaeret', 'flylogg'] } });
  assert.equal((await call(e, kari, '/api/konto/tokens', { site: 'vaeret', method: 'POST', body: { name: 'PC', sites: ['flylogg', 'vaeret'], days: 365 } })).status, 400);
  const made = await call(e, kari, '/api/konto/tokens', { site: 'vaeret', method: 'POST', body: { name: 'PC', sites: ['flylogg', 'vaeret'], days: 90 } });
  assert.equal(made.status, 200); assert.match(made.body.token, /^hn_[A-Za-z0-9_-]{40,}$/);
  const t = made.body.token;
  const ok = await checkToken(e, t, 'vaeret');
  assert.equal(ok.allowed, true);
  assert.equal(ok.email_hash, await emailHash(kari), 'siden finner sin egen bruker uten adressen');
  assert.equal((await checkToken(e, t, 'status')).allowed, false);
  assert.equal((await checkToken(e, t + 'x', 'vaeret')).allowed, false);
  // Tokenet lagres bare som hash
  assert.ok(!JSON.stringify(e.ACCOUNT_DB.raw.prepare('SELECT * FROM tokens').all()).includes(t));
  // Lavere nivå: tokenet slutter å virke
  await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { level: 'basic' } });
  assert.equal((await checkToken(e, t, 'vaeret')).allowed, false);
  await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { level: 'vip', sites: ['flylogg'] } });
  assert.equal((await checkToken(e, t, 'vaeret')).allowed, false);
  assert.equal((await checkToken(e, t, 'flylogg')).allowed, true);
  // Utløpt
  assert.equal((await checkToken(e, t, 'flylogg', 'api', Date.now() + 91 * 864e5)).allowed, false);
});

test('skriving krever samme opprinnelse og JSON', async () => {
  const e = env();
  const r = await handle(new Request('https://flights.example.invalid/api/konto/admin/people', {
    method: 'POST', body: '{"email":"x@example.invalid"}', headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
  }), e, { email: OWNER, site: 'flylogg' });
  assert.equal(r.status, 403);
  const r2 = await handle(new Request('https://flights.example.invalid/api/konto/me'), e, { email: 'x@example.invalid', site: 'flylogg' });
  assert.equal(r2.status, 403);
  const r3 = await handle(new Request('https://flights.example.invalid/api/konto/me'), e, { email: OWNER, site: 'ukjent' });
  assert.equal(r3.status, 401);
});

test('e-postsjekken er rask og streng', async () => {
  const { isEmail } = await import('../../src/access.js');
  assert.equal(isEmail('ola@example.invalid'), true);
  for (const bad of ['', 'ola', 'ola@', '@example.invalid', 'a@b@c.d', 'ola@example', 'ola@example.', 'o la@example.invalid', 'a;b@example.invalid']) assert.equal(isEmail(bad), false, bad);
  const t = Date.now(); isEmail('!@!.' + '!.'.repeat(100000)); assert.ok(Date.now() - t < 50);
});

test('en Admin som ikke er eieren, kan ikke endre andre Admin eller nivåene', async () => {
  const e = env(), a1 = 'admin1@example.invalid', a2 = 'admin2@example.invalid', b = 'bruker@example.invalid';
  const ids = {};
  for (const [m, level] of [[a1, 'admin'], [a2, 'admin'], [b, 'basic']]) {
    ids[m] = (await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: m, level, sites: ['vaeret'] } })).body.id;
  }
  assert.equal((await call(e, a1, `/api/konto/admin/people/${ids[a2]}`, { method: 'PATCH', body: { level: 'basic' } })).status, 403);
  assert.equal((await call(e, a1, `/api/konto/admin/people/${ids[a2]}`, { method: 'DELETE' })).status, 403);
  assert.equal((await call(e, a1, '/api/konto/admin/levels/basic', { method: 'PATCH', body: { name: 'Basic', rights: ['api'] } })).status, 403);
  // Vanlige brukere kan hun fortsatt endre, og eieren kan alt
  assert.equal((await call(e, a1, `/api/konto/admin/people/${ids[b]}`, { method: 'PATCH', body: { level: 'premium' } })).status, 200);
  assert.equal((await call(e, OWNER, `/api/konto/admin/people/${ids[a2]}`, { method: 'PATCH', body: { level: 'vip' } })).status, 200);
  assert.equal((await call(e, OWNER, '/api/konto/admin/levels/basic', { method: 'PATCH', body: { name: 'Basic', rights: [] } })).status, 200);
});

test('den samlede siden (site app): hvem man er og egne innstillinger, ikke noe annet', async () => {
  const e = env(), ola = 'ola@example.invalid', kari = 'kari@example.invalid';
  await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: ola, name: 'Ola', sites: ['flylogg'] } });
  await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: kari, name: 'Kari', sites: [] } });
  const app = (who, path, opts = {}) => call(e, who, path, { ...opts, site: 'app', origin: 'https://app.example.invalid' });
  // Én side holder: Ola har bare Flylogg og er innlogget på den samlede siden, med sidene sine
  const me = await app(ola, '/api/konto/me');
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.sites, ['flylogg']);
  // Ingen sider gir 403, ukjent person også
  assert.equal((await app(kari, '/api/konto/me')).status, 403);
  assert.equal((await app('ukjent@example.invalid', '/api/konto/me')).status, 403);
  // Innstillingene har sitt eget rom, skilt fra delenes
  assert.equal((await app(ola, '/api/konto/prefs/forside', { method: 'PUT', body: { v: { order: ['a'] } } })).status, 200);
  assert.deepEqual((await app(ola, '/api/konto/prefs')).body.prefs.forside.v, { order: ['a'] });
  assert.equal((await app(ola, '/api/konto/prefs')).body.site, 'app');
  assert.deepEqual((await call(e, ola, '/api/konto/prefs', { site: 'flylogg' })).body.prefs, {});
  assert.equal((await app(ola, '/api/konto/prefs/forside', { method: 'DELETE' })).status, 200);
  assert.deepEqual((await app(ola, '/api/konto/prefs')).body.prefs, {});
  // Tokener, eksport og admin finnes ikke for den samlede siden, heller ikke for eieren
  for (const p of ['/api/konto/tokens', '/api/konto/eksport', '/api/konto/admin/people', '/api/konto/admin/log', '/api/konto/me/x']) {
    assert.equal((await app(OWNER, p)).status, 404, p);
  }
  assert.equal((await app(OWNER, '/api/konto/tokens', { method: 'POST', body: { name: 'x' } })).status, 404);
  // «app» er ikke en side man kan få kryss for
  const add = await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: 'per@example.invalid', sites: ['app'] } });
  const people = (await call(e, OWNER, '/api/konto/admin/people')).body.people;
  assert.deepEqual(people.find((p) => p.id === add.body.id).sites, []);
});

test('innstillinger følger personen mellom enheter, per side, og slettes med personen', async () => {
  const e = env(), ola = 'ola@example.invalid';
  const add = await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: ola, name: 'Ola', sites: ['vaeret', 'flylogg'] } });
  const put = (who, key, v, site = 'vaeret') => call(e, who, `/api/konto/prefs/${key}`, { method: 'PUT', body: { v }, site });
  let r = await put(ola, 'favorites', ['s1', 's2']);
  assert.equal(r.status, 200); assert.equal(typeof r.body.at, 'number');
  await put(ola, 'flyvaerArea', { kind: 'near' });
  r = await call(e, ola, '/api/konto/prefs', { site: 'vaeret' });
  assert.deepEqual(r.body.prefs.favorites.v, ['s1', 's2']);
  assert.equal(r.body.id, add.body.id, 'id-en, så siden vet om en annen har logget inn på enheten');
  assert.deepEqual(r.body.prefs.flyvaerArea.v, { kind: 'near' });
  // Hver side har sine, og andre personer ser ikke dem
  assert.deepEqual((await call(e, ola, '/api/konto/prefs', { site: 'flylogg' })).body.prefs, {});
  assert.deepEqual((await call(e, OWNER, '/api/konto/prefs', { site: 'vaeret' })).body.prefs, {});
  // Siste skriving gjelder, null og DELETE fjerner
  await put(ola, 'favorites', ['s2']);
  assert.deepEqual((await call(e, ola, '/api/konto/prefs', { site: 'vaeret' })).body.prefs.favorites.v, ['s2']);
  assert.equal((await call(e, ola, '/api/konto/prefs/flyvaerArea', { method: 'DELETE', site: 'vaeret' })).status, 200);
  assert.equal((await call(e, ola, '/api/konto/prefs', { site: 'vaeret' })).body.prefs.flyvaerArea, undefined);
  // Ingen tilgang til siden, ugyldig navn, for stor verdi og for mange nøkler avvises
  assert.equal((await put(ola, 'favorites', ['x'], 'status')).status, 403);
  assert.equal((await put(ola, 'Bad-key', 1)).status, 404);
  assert.equal((await put(ola, 'big', 'x'.repeat(5000))).status, 413);
  for (let i = 0; i < 19; i++) assert.equal((await put(ola, `k${i}`, i)).status, 200);
  assert.equal((await put(ola, 'k99', 1)).status, 400);
  assert.equal((await put(ola, 'k3', 3)).status, 200);
  // Skriving må komme fra samme side
  const cross = await handle(new Request('https://flights.example.invalid/api/konto/prefs/favorites', { method: 'PUT', body: '{"v":[]}',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' } }), e, { email: ola, site: 'vaeret' });
  assert.equal(cross.status, 403);
  // Gjennom den samlede siden (APP_ORIGINS) kommer skrivingen fra den adressen, med delens egen adresse i forespørselen
  const viaApp = (env2) => handle(new Request('https://flights.example.invalid/api/konto/prefs/favorites', { method: 'PUT', body: '{"v":["s9"]}',
    headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Origin: 'https://app.example.invalid' } }), env2, { email: ola, site: 'vaeret' });
  assert.equal((await viaApp(e)).status, 403);
  assert.equal((await viaApp({ ...e, APP_ORIGINS: 'https://app.example.invalid' })).status, 200);
  // Når personen fjernes, forsvinner innstillingene
  assert.equal((await call(e, OWNER, `/api/konto/admin/people/${add.body.id}`, { method: 'DELETE' })).status, 200);
  assert.equal(e.ACCOUNT_DB.raw.prepare('SELECT COUNT(*) AS n FROM prefs').get().n, 0);
});

test('eksport: alt om den innloggede, uten sjekksummer, tokener eller andre', async () => {
  const e = env(), ola = 'ola@example.invalid', kari = 'kari@example.invalid';
  const add = async (email, name) => (await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email, name, level: 'premium', sites: ['flylogg', 'vaeret'] } })).body.id;
  const id = await add(ola, 'Ola'); await add(kari, 'Kari');
  await call(e, OWNER, `/api/konto/admin/people/${id}`, { method: 'PATCH', body: { grants: [{ right: 'station:10042', allow: true }] } });
  await call(e, ola, '/api/konto/prefs/favorites', { method: 'PUT', body: { v: ['s1'] }, site: 'vaeret' });
  await call(e, kari, '/api/konto/prefs/favorites', { method: 'PUT', body: { v: ['kari-s'] }, site: 'vaeret' });
  const made = await call(e, ola, '/api/konto/tokens', { site: 'vaeret', method: 'POST', body: { name: 'PC', sites: ['vaeret'], days: 30 } });
  const r = await call(e, ola, '/api/konto/eksport');
  assert.equal(r.status, 200);
  const x = r.body;
  assert.equal(x.format, 'konto-eksport');
  assert.equal(x.person.id, id); assert.equal(x.person.name, 'Ola'); assert.equal(x.person.level.id, 'premium');
  assert.deepEqual(x.grants.map((g) => g.right), ['station:10042']);
  assert.deepEqual(x.prefs.vaeret.favorites.v, ['s1']);
  assert.equal(x.tokens.length, 1); assert.equal(x.tokens[0].name, 'PC');
  assert.ok(x.log.length >= 1 && x.log.every((l) => l.by === 'admin' || l.by === 'deg'));
  const text = JSON.stringify(x);
  for (const bad of [made.body.token, await emailHash(ola), 'kari', 'Kari', OWNER, ola]) assert.ok(!text.includes(bad), bad);
  assert.equal((await call(e, 'ukjent@example.invalid', '/api/konto/eksport')).status, 403);
});

test('klubbturene i Flylogg er en egen rettighet som Admin får og VIP har som utgangspunkt', () => {
  assert.ok(RIGHT.test('clubflights'));
  assert.ok(effective({ id: 'admin', rights: ['*'] }, []).rights.includes('clubflights'));
  assert.ok(DEFAULT_LEVELS.find((l) => l.id === 'vip').rights.includes('clubflights'));
  assert.ok(!DEFAULT_LEVELS.find((l) => l.id === 'premium').rights.includes('clubflights'));
  // Spør om turene i Flylogg: VIP og Admin
  assert.ok(RIGHT.test('ask'));
  assert.ok(effective({ id: 'admin', rights: ['*'] }, []).rights.includes('ask'));
  assert.ok(DEFAULT_LEVELS.find((l) => l.id === 'vip').rights.includes('ask'));
  assert.ok(!DEFAULT_LEVELS.find((l) => l.id === 'premium').rights.includes('ask'));
});

test('ownerPrefs gir bare valgene til eieren, for jobber uten innlogget person', async () => {
  const { ownerPrefs } = await import('../../src/prefs.js');
  const e = env(), ola = 'ola@example.invalid';
  await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email: ola, name: 'Ola', sites: ['vaeret'] } });
  await call(e, ola, '/api/konto/prefs/favorites', { method: 'PUT', body: { v: ['ola-1'] }, site: 'vaeret' });
  await call(e, OWNER, '/api/konto/prefs/favorites', { method: 'PUT', body: { v: ['s1'] }, site: 'vaeret' });
  await call(e, OWNER, '/api/konto/prefs/fitAlert', { method: 'PUT', body: { v: { on: true } }, site: 'vaeret' });
  const r = await ownerPrefs(e, 'vaeret');
  assert.equal(r.ok, true);
  assert.deepEqual(r.prefs.favorites.v, ['s1']);
  assert.deepEqual(r.prefs.fitAlert.v, { on: true });
  assert.deepEqual((await ownerPrefs(e, 'flylogg')).prefs, {});
  assert.equal((await ownerPrefs(e, 'ukjent')).ok, false);
  assert.equal((await ownerPrefs({ ...e, OWNER_EMAIL: '' }, 'vaeret')).ok, false);
  // Feil i databasen gir ok: false, aldri et kast
  assert.equal((await ownerPrefs({ ...e, ACCOUNT_DB: null }, 'vaeret')).ok, false);
});

test('prefsWith gir valgene til dem som har lagret nøkkelen og fortsatt har tilgang til siden', async () => {
  const { prefsWith } = await import('../../src/prefs.js');
  const e = env();
  const add = async (email, sites) => (await call(e, OWNER, '/api/konto/admin/people', { method: 'POST', body: { email, name: email.split('@')[0], sites } })).body.id;
  const ola = await add('ola@example.invalid', ['vaeret']);
  const kari = await add('kari@example.invalid', ['vaeret']);
  await add('per@example.invalid', ['vaeret']);
  const put = (who, key, v) => call(e, who, `/api/konto/prefs/${key}`, { method: 'PUT', body: { v }, site: 'vaeret' });
  await put('ola@example.invalid', 'fitAlert', { on: true });
  await put('ola@example.invalid', 'favorites', ['s1']);
  await put('kari@example.invalid', 'fitAlert', { on: false });
  await put('per@example.invalid', 'favorites', ['s2']);
  await put(OWNER, 'fitAlert', { on: true });
  let r = await prefsWith(e, 'vaeret', 'fitAlert');
  assert.equal(r.ok, true);
  assert.deepEqual(r.people.map((p) => p.id).sort(), ['eier', ola, kari].sort(), 'bare de som har nøkkelen, ikke per');
  const o = r.people.find((p) => p.id === ola);
  assert.deepEqual(o.prefs.favorites.v, ['s1']);
  assert.deepEqual(Object.keys(o).sort(), ['id', 'prefs'], 'ingen adresse, navn eller nivå');
  // Uten tilgang til siden lenger: ikke med
  e.ACCOUNT_DB.raw.prepare('UPDATE people SET sites = ? WHERE id = ?').run('["flylogg"]', kari);
  r = await prefsWith(e, 'vaeret', 'fitAlert');
  assert.ok(!r.people.some((p) => p.id === kari));
  assert.equal((await prefsWith(e, 'ukjent', 'fitAlert')).ok, false);
  assert.equal((await prefsWith(e, 'vaeret', '../x')).ok, false);
  // Bare nøklene i PREFS_WITH: andre nøkler og andre sider gir ingenting, og svaret har bare nøklene jobben trenger
  await put('ola@example.invalid', 'flyvaerArea', { id: 'x' });
  assert.equal((await prefsWith(e, 'vaeret', 'favorites')).ok, false);
  assert.equal((await prefsWith(e, 'flylogg', 'fitAlert')).ok, false);
  assert.equal((await prefsWith(e, 'vaeret', 'constructor')).ok, false);
  const o2 = (await prefsWith(e, 'vaeret', 'fitAlert')).people.find((p) => p.id === ola);
  assert.deepEqual(Object.keys(o2.prefs).sort(), ['favorites', 'fitAlert']);
  assert.equal((await prefsWith({ ...e, ACCOUNT_DB: null }, 'vaeret', 'fitAlert')).ok, false);
  // Side for side med markøren: alle kommer med, hver én gang (Codex F16: før stoppet lista ved 500)
  const seen = [];
  let after = '';
  do {
    const pg = await prefsWith(e, 'vaeret', 'fitAlert', { after, limit: 1 });
    assert.equal(pg.ok, true);
    seen.push(...pg.people.map((p) => p.id));
    after = pg.next;
  } while (after);
  assert.deepEqual(seen.sort(), ['eier', ola].sort());
  assert.equal((await prefsWith(e, 'vaeret', 'fitAlert')).next, null);
});

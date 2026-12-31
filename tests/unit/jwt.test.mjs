// Konto sjekker JWT-en fra Access selv i /api/konto/ (src/jwt.js). Nøklene og JWT-ene lages her; adresser på example.invalid.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { jwtEmail, verifiedWho, clearCerts } from '../../src/jwt.js';

const TEAM = 'team.example.invalid';
const NOW = Date.parse('2027-01-10T12:00:00Z');
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };

async function sign(payload, { kid = 'k1', key = pair.privateKey } = {}) {
  const head = enc({ alg: 'RS256', kid }), body = enc(payload);
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`))).toString('base64url');
  return `${head}.${body}.${sig}`;
}
const good = (over = {}) => ({ iss: `https://${TEAM}`, aud: ['aud1'], email: 'Ola@Example.invalid', exp: NOW / 1000 + 600, ...over });
const req = (jwt, path = '/api/konto/me') => new Request(`https://flights.example.invalid${path}`, { headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} });
let calls = 0;
const fetcher = async () => { calls++; return new Response(JSON.stringify({ keys: [jwk] })); };
const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: 'aud1' };

beforeEach(() => { clearCerts(); calls = 0; });

test('gyldig JWT gir adressen, alt annet gir null', async () => {
  assert.equal(await jwtEmail(req(await sign(good())), env, { fetcher, now: NOW }), 'ola@example.invalid');
  assert.equal(await jwtEmail(req(await sign(good({ exp: NOW / 1000 - 1 }))), env, { fetcher, now: NOW }), null, 'utløpt');
  assert.equal(await jwtEmail(req(await sign(good({ iss: 'https://annet.example.invalid' }))), env, { fetcher, now: NOW }), null, 'annen utsteder');
  assert.equal(await jwtEmail(req(await sign(good(), { key: other.privateKey })), env, { fetcher, now: NOW }), null, 'feil nøkkel');
  assert.equal(await jwtEmail(req(await sign(good({ email: undefined }))), env, { fetcher, now: NOW }), null, 'uten e-post');
  assert.equal(await jwtEmail(req(null), env, { fetcher, now: NOW }), null, 'uten JWT');
  assert.equal(await jwtEmail(req(await sign(good())), {}, { fetcher, now: NOW }), null, 'uten team');
  // Bare appene i ACCESS_AUD
  assert.equal(await jwtEmail(req(await sign(good())), { ...env, ACCESS_AUD: 'aud2' }, { fetcher, now: NOW }), null, 'annen app');
  assert.equal(await jwtEmail(req(await sign(good())), { ...env, ACCESS_AUD: 'aud2, aud1' }, { fetcher, now: NOW }), 'ola@example.invalid');
  assert.equal(await jwtEmail(req(await sign(good({ aud: 'aud1' }))), env, { fetcher, now: NOW }), 'ola@example.invalid', 'aud som tekst');
  assert.equal(await jwtEmail(req(await sign(good({ aud: undefined }))), env, { fetcher, now: NOW }), null, 'uten aud');
  // Uten lista godtas ingen, også når JWT-en ellers er gyldig
  assert.equal(await jwtEmail(req(await sign(good())), { ACCESS_TEAM_DOMAIN: TEAM }, { fetcher, now: NOW }), null, 'uten ACCESS_AUD');
  assert.equal(await jwtEmail(req(await sign(good())), { ...env, ACCESS_AUD: ' , ' }, { fetcher, now: NOW }), null, 'tom ACCESS_AUD');
});

test('ukjent nøkkel-id henter nøklene høyst én gang i minuttet', async () => {
  await jwtEmail(req(await sign(good())), env, { fetcher, now: NOW });
  assert.equal(calls, 1);
  const bad = await sign(good(), { kid: 'ukjent' });
  for (let i = 0; i < 5; i++) assert.equal(await jwtEmail(req(bad), env, { fetcher, now: NOW + 30e3 + i }), null);
  assert.equal(calls, 1, 'innenfor minuttet etter siste henting');
  await jwtEmail(req(bad), env, { fetcher, now: NOW + 61e3 });
  assert.equal(calls, 2);
});

test('Konto bruker adressen i JWT-en, ikke den siden sier', async () => {
  const jwt = await sign(good());
  assert.deepEqual(await verifiedWho(req(jwt), env, { email: 'ola@example.invalid', site: 'flylogg' }, { fetcher, now: NOW }), { email: 'ola@example.invalid', site: 'flylogg' });
  // En annen adresse enn JWT-en: ingen
  assert.deepEqual(await verifiedWho(req(jwt), env, { email: 'eier@example.invalid', site: 'flylogg' }, { fetcher, now: NOW }), { site: 'flylogg' });
  // Uten JWT: ingen, selv om siden sier eierens adresse
  assert.deepEqual(await verifiedWho(req(null), env, { email: 'eier@example.invalid', site: 'flylogg' }, { fetcher, now: NOW }), { site: 'flylogg' });
  // Filene under /konto/ trenger ingen
  assert.deepEqual(await verifiedWho(req(null, '/konto/'), env, { site: 'vaeret' }, { fetcher, now: NOW }), { site: 'vaeret' });
  // Bare lokalt med DEV_USER kan siden sende adressen uten JWT
  const local = new Request('http://localhost:4341/api/konto/me');
  assert.deepEqual(await verifiedWho(local, { ...env, DEV_USER: 'eier@example.invalid' }, { email: 'eier@example.invalid', site: 'flylogg' }, { fetcher, now: NOW }), { email: 'eier@example.invalid', site: 'flylogg' });
  // DEV_USER gjelder aldri utenfor localhost, selv om den skulle være satt i drift
  assert.deepEqual(await verifiedWho(req(null), { ...env, DEV_USER: 'eier@example.invalid' }, { email: 'eier@example.invalid', site: 'flylogg' }, { fetcher, now: NOW }), { site: 'flylogg' });
});

test('wrangler.jsonc har lista over appene, med gyldige aud-er', async () => {
  const { readFileSync } = await import('node:fs');
  const { audsOf } = await import('../../src/jwt.js');
  const text = readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
  const m = text.match(/"ACCESS_AUD":\s*"([^"]*)"/);
  assert.ok(m, 'ACCESS_AUD står i vars');
  const auds = audsOf({ ACCESS_AUD: m[1] });
  assert.equal(auds.length, 4, 'app, flights, wx og status');
  assert.equal(new Set(auds).size, auds.length, 'ingen dobbel');
  for (const a of auds) assert.match(a, /^[0-9a-f]{64}$/);
});

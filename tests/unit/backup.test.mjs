// Sikkerhetskopien, gjenopprettingen og sammendraget til Status. Oppdiktede adresser på example.invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from '../support/d1.mjs';
import { fakeR2 } from '../support/r2.mjs';
import { accessFor } from '../../src/access.js';
import { backup, latestBackup, KEEP_DAYS } from '../../src/backup.js';
import { snapshot, report } from '../../src/status.js';
import { buildRestore } from '../../scripts/restore.mjs';

const OWNER = 'eier@example.invalid';
const NOW = Date.parse('2027-01-10T03:17:00Z');
const env = () => ({ ACCOUNT_DB: fakeD1(), BACKUP: fakeR2(), OWNER_EMAIL: OWNER, OWNER_NAME: 'Eier' });

test('kopien har alle tabellene og manifestet sist, uten adresser', async () => {
  const e = env();
  await accessFor(e, OWNER, 'status');
  const r = await backup(e, NOW);
  assert.equal(r.ok, true);
  const keys = [...e.BACKUP.map.keys()];
  for (const t of ['people', 'grants', 'levels', 'tokens', 'log', 'manifest']) assert.ok(keys.includes(`backup/2027-01-10/${t}.json`), t);
  const man = JSON.parse(e.BACKUP.map.get('backup/2027-01-10/manifest.json'));
  assert.equal(man.rows.people, 1);
  assert.equal(man.rows.levels, 4);
  assert.ok(![...e.BACKUP.map.values()].some((v) => v.includes(OWNER)));
  assert.equal(await latestBackup(e.BACKUP), '2027-01-10');
  // Samme dag igjen lager ikke en ny kopi
  const before = e.BACKUP.map.get('backup/2027-01-10/people.json');
  await e.ACCOUNT_DB.prepare("UPDATE people SET name = 'Endret'").run();
  await backup(e, NOW + 1000);
  assert.equal(e.BACKUP.map.get('backup/2027-01-10/people.json'), before);
});

test('gamle kopier slettes', async () => {
  const e = env();
  e.BACKUP.map.set('backup/2026-11-01/manifest.json', '{}');
  e.BACKUP.map.set('backup/2026-11-01/people.json', '[]');
  const keep = new Date(NOW - (KEEP_DAYS - 1) * 86400000).toISOString().slice(0, 10);
  e.BACKUP.map.set(`backup/${keep}/manifest.json`, '{}');
  await backup(e, NOW);
  assert.ok(!e.BACKUP.map.has('backup/2026-11-01/manifest.json'));
  assert.ok(!e.BACKUP.map.has('backup/2026-11-01/people.json'));
  assert.ok(e.BACKUP.map.has(`backup/${keep}/manifest.json`));
});

test('gjenopprettingen kontrollerer delene og gir SQL', async () => {
  const e = env();
  await accessFor(e, OWNER, 'status');
  await backup(e, NOW);
  const files = {};
  for (const [k, v] of e.BACKUP.map) files[k.split('/').pop()] = v;
  const { sql, rows } = buildRestore(files);
  assert.equal(rows.people, 1);
  assert.match(sql, /DELETE FROM people;/);
  assert.match(sql, /INSERT INTO levels/);
  // Legg SQL-en inn i en tom database og sjekk at eieren og nivåene er der
  const db2 = fakeD1();
  await accessFor({ ACCOUNT_DB: db2, OWNER_EMAIL: 'annen@example.invalid' }, 'annen@example.invalid', 'status');
  db2.raw.exec(sql.replace('PRAGMA defer_foreign_keys = true;', ''));
  assert.equal(db2.raw.prepare('SELECT count(*) AS n FROM people').get().n, 1);
  assert.equal(db2.raw.prepare('SELECT count(*) AS n FROM levels').get().n, 4);
  // En endret del stoppes
  const bad = { ...files, 'people.json': files['people.json'].replace('Eier', 'Annen') };
  assert.throws(() => buildRestore(bad), /stemmer ikke/);
  assert.throws(() => buildRestore({ ...files, 'tokens.json': undefined }), /mangler/);
});

test('sammendraget til Status: venter, ok og gammel kopi', async () => {
  const e = env();
  let s = await snapshot(e, NOW);
  assert.equal(s.service, 'account');
  assert.equal(s.jobs.backup, 'never');
  assert.equal(s.state, 'degraded');
  await accessFor(e, OWNER, 'status');
  await backup(e, NOW);
  await e.ACCOUNT_DB.prepare("INSERT INTO app_kv (k, v) VALUES ('cleanup', ?1)").bind(JSON.stringify({ at: NOW, ok: true })).run();
  s = await snapshot(e, NOW + 3600000);
  assert.equal(s.state, 'ok');
  assert.equal(s.backup.state, 'ok');
  assert.deepEqual(s.jobs, { cleanup: 'ok', backup: 'ok' });
  assert.ok(!JSON.stringify(s).includes('example.invalid'));
  s = await snapshot(e, NOW + 30 * 3600000);
  assert.equal(s.backup.state, 'late');
  assert.equal(s.state, 'degraded');
  // Uten binding sendes ingenting, og en feil hos Status kaster ikke
  assert.deepEqual(await report(e, NOW), { skipped: 'ingen binding' });
  const r = await report({ ...e, STATUS: { report: async () => { throw new Error('nede'); } } }, NOW);
  assert.equal(r.ok, false);
  const got = [];
  assert.equal((await report({ ...e, STATUS: { report: async (x) => { got.push(x); return { ok: true }; } } }, NOW + 3600000)).ok, true);
  // Bare en positiv kvittering er levert
  assert.deepEqual(await report({ ...e, STATUS: { report: async () => ({ ok: false, error: 'kontrakt' }) } }, NOW), { ok: false, error: 'avvist: kontrakt' });
  assert.deepEqual(await report({ ...e, STATUS: { report: async () => undefined } }, NOW), { ok: false, error: 'ingen kvittering' });
  assert.equal(got[0].schema, 'hofstadnet-status/1');
});

test('gjenopprettingen gjør ikke tokener gyldige igjen, og krever alle tabellene én gang', async () => {
  const { createToken, checkToken } = await import('../../src/tokens.js');
  const { resolve } = await import('../../src/access.js');
  const e = env();
  await accessFor(e, OWNER, 'status');
  const me = await resolve(e, OWNER, NOW);
  const made = await createToken(e.ACCOUNT_DB, me, { name: 'prøve', sites: ['status'], days: 30 }, NOW);
  assert.ok(made.token, 'tokenet ble laget');
  await backup(e, NOW);
  const files = {};
  for (const [k, v] of e.BACKUP.map) files[k.split('/').pop()] = v;
  // Tokenet trekkes tilbake etter kopien. Gjenopprettingen skal ikke gjøre det gyldig igjen.
  const { sql, rows, check } = buildRestore(files);
  assert.equal(rows.tokens, 0);
  assert.equal(check.tokensSkipped, 1);
  assert.equal(check.admins, 1);
  assert.doesNotMatch(sql, /INSERT INTO tokens/);
  assert.match(sql, /DELETE FROM tokens;/);
  e.ACCOUNT_DB.raw.exec(sql.replace('PRAGMA defer_foreign_keys = true;', ''));
  assert.equal((await checkToken(e, made.token, 'status', 'api', NOW + 1000)).allowed, false);
  // Personer med tilgang i kopien legges inn uten (eierens egen rad står), og unntakene legges ikke inn
  e.ACCOUNT_DB.raw.exec(`INSERT INTO people (id, email_hash, hint, name, level, sites, created_at, origin) VALUES ('p2', 'h2', 'p…@example.invalid', 'Pilot', 'admin', '["status","vaeret"]', 1, 'konto')`);
  e.ACCOUNT_DB.raw.exec(`INSERT INTO grants (person_id, rkey, allow, created_at) VALUES ('p2', 'site:flylogg', 1, 1)`);
  await backup(e, NOW + 86400000);
  const files2 = {};
  for (const [k, v] of e.BACKUP.map) if (k.includes(new Date(NOW + 86400000).toISOString().slice(0, 10))) files2[k.split('/').pop()] = v;
  const safe = buildRestore(files2);
  assert.equal(safe.check.accessRemoved, 1);
  assert.equal(safe.check.grantsSkipped, 1);
  assert.doesNotMatch(safe.sql, /INSERT INTO grants/);
  assert.match(safe.sql, /'p2', 'h2', 'p…@example.invalid', 'Pilot', 'basic', '\[\]'/);
  assert.match(safe.sql, /'eier'[^\n]*'admin'/);
  const full = buildRestore(files2, { keepAccess: true });
  assert.equal(full.check.accessRemoved, 0);
  assert.match(full.sql, /INSERT INTO grants/);
  assert.match(full.sql, /'p2'[^\n]*'admin', '\["status","vaeret"\]'/);
  // Med --behold-tokener legges de inn
  assert.match(buildRestore(files, { keepTokens: true }).sql, /INSERT INTO tokens/);
  // En tabell to ganger, eller en som mangler, stopper
  const man = JSON.parse(files['manifest.json']);
  const twice = { ...files, 'manifest.json': JSON.stringify({ ...man, parts: [...man.parts, man.parts[0]] }) };
  assert.throws(() => buildRestore(twice), /2 ganger/);
  const missing = { ...files, 'manifest.json': JSON.stringify({ ...man, parts: man.parts.filter((p) => p.table !== 'grants') }) };
  assert.throws(() => buildRestore(missing), /grants mangler/);
  // Eldre kopier uten innstillingene (prefs) kan fortsatt gjenopprettes, og da står prefs urørt
  const old = { ...files, 'manifest.json': JSON.stringify({ ...man, parts: man.parts.filter((p) => p.table !== 'prefs') }) };
  assert.doesNotMatch(buildRestore(old).sql, /prefs/);
  assert.ok(man.parts.some((p) => p.table === 'prefs'), 'nye kopier har med innstillingene');
});

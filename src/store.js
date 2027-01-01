// Tabellene i D1 (binding ACCOUNT_DB). Lages ved første bruk og utvides med addColumn, aldri med endringer som bryter.
//
// - people: én rad per person. Bare SHA-256 av e-postadressen (email_hash), en forkortet adresse som admin kjenner igjen
//   (hint, «o…@example.com»), navn, nivå og hvilke sider personen har kryss på (sites, JSON-liste).
// - grants: unntak for én person: en rettighet gitt (allow = 1) eller tatt bort (allow = 0), f.eks. «station:10042».
// - levels: nivåene. Id-en er fast og brukes i koden; navnet og rettighetene endres av admin.
// - tokens: tokener til API og MCP. Bare SHA-256 av tokenet, hvilke sider det gjelder, og utløp.
// - log: hvem som endret hva. Bare id-er, aldri adresser eller tokener.
// - prefs: innstillinger som følger personen mellom enheter (src/prefs.js): person, side, nøkkel, liten JSON-verdi, tid.
// - reports, report_images: «Meld fra» fra knappen i fellespakken (src/reports.js). Ikke i sikkerhetskopien.
// - app_kv: når jobbene (rydding, sikkerhetskopi) sist gikk og om de lyktes. Bare tid og ja/nei.

import { TABLES as REPORT_TABLES } from './reports.js';

export const LEVEL_IDS = ['basic', 'premium', 'vip', 'admin'];

// Utgangspunktet for nivåene. Admin endrer innholdet senere i Konto › Admin › Nivåer.
export const DEFAULT_LEVELS = [
  { id: 'basic', name: 'Basic', sort: 1, rights: [] },
  { id: 'premium', name: 'Premium', sort: 2, rights: ['history:all', 'forecast:all', 'thermal', 'api', 'mcp'] },
  { id: 'vip', name: 'VIP', sort: 3, rights: ['history:all', 'forecast:all', 'thermal', 'api', 'mcp', 'private', 'webcam', 'clubflights', 'ask'] },
  { id: 'admin', name: 'Admin', sort: 4, rights: ['*'] },
];

const TABLES = [
  `CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY, email_hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT 'basic', sites TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL,
    last_seen INTEGER, origin TEXT NOT NULL DEFAULT 'konto')`,
  `CREATE TABLE IF NOT EXISTS grants (
    person_id TEXT NOT NULL, rkey TEXT NOT NULL, allow INTEGER NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY (person_id, rkey))`,
  `CREATE TABLE IF NOT EXISTS levels (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL, rights TEXT NOT NULL DEFAULT '[]')`,
  `CREATE TABLE IF NOT EXISTS tokens (
    id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, person_id TEXT NOT NULL, name TEXT NOT NULL,
    sites TEXT NOT NULL DEFAULT '[]', write INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL, last_used INTEGER, origin TEXT NOT NULL DEFAULT 'konto')`,
  'CREATE INDEX IF NOT EXISTS tokens_person ON tokens (person_id)',
  `CREATE TABLE IF NOT EXISTS log (
    at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT)`,
  'CREATE INDEX IF NOT EXISTS log_at ON log (at)',
  'CREATE TABLE IF NOT EXISTS app_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS prefs (
    person_id TEXT NOT NULL, site TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (person_id, site, k)) WITHOUT ROWID`,
];

let ready = null;

/** Lager tabellene og nivåene første gang i hver isolat. */
export function ensureSchema(db) {
  if (!ready || ready.db !== db) {
    const p = (async () => {
      for (const sql of [...TABLES, ...REPORT_TABLES]) await db.prepare(sql).run();
      for (const l of DEFAULT_LEVELS) {
        await db.prepare('INSERT OR IGNORE INTO levels (id, name, sort, rights) VALUES (?1, ?2, ?3, ?4)')
          .bind(l.id, l.name, l.sort, JSON.stringify(l.rights)).run();
      }
    })();
    ready = { db, p };
    p.catch(() => { ready = null; });
  }
  return ready.p;
}

export const audit = (db, actor, action, target = null, detail = null, now = Date.now()) =>
  db.prepare('INSERT INTO log (at, actor, action, target, detail) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(now, actor, action, target, detail == null ? null : JSON.stringify(detail)).run();

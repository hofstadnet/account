#!/usr/bin/env node
// Gjenoppretting av Konto fra en sikkerhetskopi (src/backup.js). Leser en mappe med manifest.json og <tabell>.json
// (hentet fra R2 eller fra kopien utenfor Cloudflare), kontrollerer hver del mot manifestet (antall rader og SHA-256),
// og skriver SQL som legger radene inn igjen. Skriver aldri innholdet til skjermen, bare antall.
//
//   node scripts/restore.mjs <mappe> restore.sql
//   npx wrangler d1 execute hofstadnet-account --remote --file restore.sql
//
// SQL-en tømmer tabellene først, så kjør den bare når databasen skal settes tilbake til kopien.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const TABLES = ['people', 'grants', 'levels', 'tokens', 'log'];
const COL = /^[a-z_]+$/;
const lit = (v) => (v == null ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : `'${String(v).replace(/'/g, "''")}'`);

/** Gir { sql, rows } eller kaster med en kort grunn. files: navn → tekst. */
export function buildRestore(files) {
  const man = JSON.parse(files['manifest.json'] ?? (() => { throw new Error('manifest.json mangler'); })());
  if (!Array.isArray(man.parts)) throw new Error('manifestet har ingen deler');
  const out = ['PRAGMA defer_foreign_keys = true;'];
  const rows = {};
  for (const p of man.parts) {
    if (!TABLES.includes(p.table)) throw new Error(`ukjent tabell ${p.table}`);
    const text = files[basename(p.key)];
    if (text == null) throw new Error(`${p.table}.json mangler`);
    if (createHash('sha256').update(text).digest('hex') !== p.sha256) throw new Error(`${p.table}.json stemmer ikke med manifestet`);
    const list = JSON.parse(text);
    if (!Array.isArray(list) || list.length !== p.rows) throw new Error(`${p.table}.json har feil antall rader`);
    out.push(`DELETE FROM ${p.table};`);
    for (const r of list) {
      const cols = Object.keys(r);
      if (!cols.every((c) => COL.test(c))) throw new Error(`ugyldig kolonne i ${p.table}`);
      out.push(`INSERT INTO ${p.table} (${cols.join(', ')}) VALUES (${cols.map((c) => lit(r[c])).join(', ')});`);
    }
    rows[p.table] = list.length;
  }
  return { sql: out.join('\n') + '\n', rows };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [dir, target] = process.argv.slice(2);
  if (!dir || !target) { console.error('Bruk: node scripts/restore.mjs <mappe> restore.sql'); process.exit(1); }
  const files = {};
  for (const n of ['manifest.json', ...TABLES.map((t) => `${t}.json`)]) { try { files[n] = readFileSync(join(dir, n), 'utf8'); } catch { /* sjekkes mot manifestet */ } }
  try {
    const { sql, rows } = buildRestore(files);
    writeFileSync(target, sql);
    console.log('Klar:', Object.entries(rows).map(([t, n]) => `${t} ${n}`).join(', '));
  } catch (e) { console.error('Stopper:', e.message); process.exit(1); }
}

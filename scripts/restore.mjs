#!/usr/bin/env node
// Gjenoppretting av Konto fra en sikkerhetskopi (src/backup.js). Leser en mappe med manifest.json og <tabell>.json
// (hentet fra R2 eller fra kopien utenfor Cloudflare), kontrollerer hver del mot manifestet (antall rader og SHA-256),
// og skriver SQL som legger radene inn igjen. Skriver aldri innholdet til skjermen, bare antall.
//
//   node scripts/restore.mjs <mappe> restore.sql [--behold-tokener] [--med-tilganger]
//   npx wrangler d1 execute hofstadnet-account --remote --file restore.sql
//
// SQL-en tømmer tabellene først, så kjør den bare når databasen skal settes tilbake til kopien.
//
// Kopien vet ikke om det som er tatt bort etter at den ble laget. Derfor:
// - Tokenene legges ikke inn igjen: alle må lage nye i Konto › Tokener. Et token som ble trukket tilbake etter kopien,
//   blir da ikke gyldig igjen. --behold-tokener legger dem inn, bare når du vet at ingen er trukket tilbake siden.
// - Personene og nivåene legges inn, men uten tilgang: ingen sider, ingen Admin og ingen unntak (grants). Tilgang som
//   ble tatt bort etter kopien, kommer da ikke tilbake av seg selv. Eieren (OWNER_EMAIL) har alltid alt og gir
//   tilgangen på nytt i Konto › Admin; kopien og loggen (log) viser hva hver hadde. --med-tilganger legger tilgangen
//   inn som i kopien, bare når du vet at ingen har mistet tilgang siden.
// - Alle tabellene må stå nøyaktig én gang i manifestet, ellers stopper skriptet. prefs (innstillinger mellom enheter)
//   kom med i kopien 28.12.2026 og kan mangle i eldre kopier: da står tabellen urørt.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const TABLES = ['people', 'grants', 'levels', 'tokens', 'log', 'prefs'];
const OPTIONAL = ['prefs'];
const COL = /^[a-z_]+$/;
const lit = (v) => (v == null ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : `'${String(v).replace(/'/g, "''")}'`);

/**
 * Gir { sql, rows, check } eller kaster med en kort grunn. files: navn → tekst. keepTokens: legg inn tokenene også.
 * check: hva som må gås gjennom før sidene åpnes (antall Admin, personer med tilgang, tokener som ikke er lagt inn).
 */
export function buildRestore(files, { keepTokens = false, keepAccess = false } = {}) {
  const man = JSON.parse(files['manifest.json'] ?? (() => { throw new Error('manifest.json mangler'); })());
  if (!Array.isArray(man.parts)) throw new Error('manifestet har ingen deler');
  const seen = man.parts.map((p) => p?.table);
  for (const t of TABLES) {
    const n = seen.filter((x) => x === t).length;
    if (n === 0 && OPTIONAL.includes(t)) continue;
    if (n !== 1) throw new Error(n ? `${t} står ${n} ganger i manifestet` : `${t} mangler i manifestet`);
  }
  const out = ['PRAGMA defer_foreign_keys = true;'];
  const rows = {};
  const check = { admins: 0, people: 0, tokensSkipped: 0, accessRemoved: 0, grantsSkipped: 0 };
  for (const p of man.parts) {
    if (!TABLES.includes(p.table)) throw new Error(`ukjent tabell ${p.table}`);
    const text = files[basename(p.key)];
    if (text == null) throw new Error(`${p.table}.json mangler`);
    if (createHash('sha256').update(text).digest('hex') !== p.sha256) throw new Error(`${p.table}.json stemmer ikke med manifestet`);
    const list = JSON.parse(text);
    if (!Array.isArray(list) || list.length !== p.rows) throw new Error(`${p.table}.json har feil antall rader`);
    out.push(`DELETE FROM ${p.table};`);
    if (p.table === 'people') { check.people = list.length; check.admins = list.filter((r) => r?.level === 'admin').length; }
    if (p.table === 'tokens' && !keepTokens) { check.tokensSkipped = list.length; rows.tokens = 0; continue; }
    if (p.table === 'grants' && !keepAccess) { check.grantsSkipped = list.length; rows.grants = 0; continue; }
    for (let r of list) {
      // Uten tilgang til eieren har sett over den: ingen sider og ikke Admin (eierens egen rad står som den er)
      if (p.table === 'people' && !keepAccess && r?.origin !== 'eier' && (r.level === 'admin' || (r.sites && r.sites !== '[]'))) {
        check.accessRemoved++;
        r = { ...r, sites: '[]', level: r.level === 'admin' ? 'basic' : r.level };
      }
      const cols = Object.keys(r);
      if (!cols.every((c) => COL.test(c))) throw new Error(`ugyldig kolonne i ${p.table}`);
      out.push(`INSERT INTO ${p.table} (${cols.join(', ')}) VALUES (${cols.map((c) => lit(r[c])).join(', ')});`);
    }
    rows[p.table] = list.length;
  }
  return { sql: out.join('\n') + '\n', rows, check };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const keepTokens = args.includes('--behold-tokener');
  const keepAccess = args.includes('--med-tilganger');
  const [dir, target] = args.filter((a) => !a.startsWith('--'));
  if (!dir || !target) { console.error('Bruk: node scripts/restore.mjs <mappe> restore.sql [--behold-tokener] [--med-tilganger]'); process.exit(1); }
  const files = {};
  for (const n of ['manifest.json', ...TABLES.map((t) => `${t}.json`)]) { try { files[n] = readFileSync(join(dir, n), 'utf8'); } catch { /* sjekkes mot manifestet */ } }
  try {
    const { sql, rows, check } = buildRestore(files, { keepTokens, keepAccess });
    writeFileSync(target, sql);
    console.log('Klar:', Object.entries(rows).map(([t, n]) => `${t} ${n}`).join(', '));
    if (check.tokensSkipped) console.log(`${check.tokensSkipped} tokener er ikke lagt inn igjen. De må lages på nytt i Konto › Tokener.`);
    if (check.accessRemoved || check.grantsSkipped) console.log(`${check.accessRemoved} personer er lagt inn uten tilgang, og ${check.grantsSkipped} unntak er ikke lagt inn. Gi tilgangen på nytt i Konto › Admin.`);
    console.log(`Før sidene åpnes: gå gjennom Konto › Admin (${check.people} personer, ${check.admins} Admin i kopien).`);
  } catch (e) { console.error('Stopper:', e.message); process.exit(1); }
}

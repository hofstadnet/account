// Innstillinger som følger personen mellom enheter: favoritter i Været, valgt område i Flyvær og lignende.
//
// Én rad per person, side og nøkkel (tabellen prefs). Verdien er en liten JSON-verdi som siden selv tolker. Konto vet
// ikke hva den betyr, sjekker bare formen og størrelsen. Siste skriving gjelder: siden har en kopi i nettleseren, slår
// sammen lista første gang en enhet logger inn og sender endringene videre (se README.md, «Innstillinger mellom enheter»).
// Ingen posisjoner, adresser eller fritekst om andre: det er sidens ansvar å bare sende valg (id-er, navn på områder).

import { SITES, personFor, effective, parseList } from './access.js';

export const KEY = /^[a-z][a-zA-Z0-9]{0,39}$/;
export const MAX_BYTES = 4096;
export const MAX_KEYS = 20;

/** Alle innstillingene til personen på siden: { nøkkel: { v, at } }. */
export async function getPrefs(db, personId, site) {
  const { results } = await db.prepare('SELECT k, v, updated_at FROM prefs WHERE person_id = ?1 AND site = ?2').bind(personId, site).all();
  const out = {};
  for (const r of results) { try { out[r.k] = { v: JSON.parse(r.v), at: r.updated_at }; } catch { /* hoppes over */ } }
  return out;
}

/**
 * Lagrer én verdi. null eller undefined sletter den. Gir { at } eller { error, status }.
 * at er tiden hos Konto, så alle enhetene sammenligner med samme klokke.
 */
export async function setPref(db, personId, site, key, value, now = Date.now()) {
  if (!KEY.test(String(key))) return { error: 'Ugyldig navn på innstillingen', status: 400 };
  if (value === null || value === undefined) {
    await db.prepare('DELETE FROM prefs WHERE person_id = ?1 AND site = ?2 AND k = ?3').bind(personId, site, key).run();
    return { at: now };
  }
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > MAX_BYTES) return { error: 'Innstillingen er for stor', status: 413 };
  const have = await db.prepare('SELECT COUNT(*) AS n, SUM(k = ?3) AS mine FROM prefs WHERE person_id = ?1 AND site = ?2').bind(personId, site, key).first();
  if (!have?.mine && (have?.n || 0) >= MAX_KEYS) return { error: 'For mange innstillinger', status: 400 };
  await db.prepare(`INSERT INTO prefs (person_id, site, k, v, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT (person_id, site, k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`).bind(personId, site, key, text, now).run();
  return { at: now };
}

/**
 * Innstillingene til eieren på siden: { ok, prefs: { nøkkel: { v, at } } }. Bare eieren (den første adressen i OWNER_EMAIL),
 * fordi bare eieren får e-post fra sidene. Bare sidene i OWNER_PREF_SITES (Været sender e-posten); andre gir { ok: false }. Metoden kaster aldri.
 */
export const OWNER_PREF_SITES = ['vaeret'];
export async function ownerPrefs(env, site) {
  if (!OWNER_PREF_SITES.includes(site)) return { ok: false, prefs: {} };
  const email = String(env.OWNER_EMAIL || '').split(/[;,\n]/)[0].trim();
  if (!email) return { ok: false, prefs: {} };
  try {
    const p = await personFor(env, email);
    return { ok: true, prefs: p?.id ? await getPrefs(env.ACCOUNT_DB, p.id, site) : {} };
  } catch (e) { console.log(JSON.stringify({ msg: 'eierens valg', ok: false, error: e?.name || 'Error' })); return { ok: false, prefs: {} }; }
}

export const MAX_PEOPLE = 500;

/**
 * Hva prefsWith kan gi ut: per side nøklene som kan spørres etter (key) og nøklene som tas med i svaret (keys). Alt
 * annet gir { ok: false }. Bindingen sier ikke hvem som spør, så lista holder svaret til det jobbene trenger.
 */
export const PREFS_WITH = { vaeret: { key: ['fitAlert'], keys: ['fitAlert', 'favorites'] } };

/**
 * Innstillingene på siden til alle som har nøkkelen key der og fortsatt har tilgang til siden: { ok, people: [{ id,
 * prefs }], next }, for jobber uten innlogget person (varsler i nettleseren kvelden før i Været, beslutning 0005). Bare
 * personer som selv har lagret nøkkelen. Gir ingen adresser, navn eller nivå. Kaster aldri.
 *
 * Sider på høyst limit (MAX_PEOPLE) personer, sortert etter id: next er markøren til neste side (gis som after), null
 * når det ikke er flere. Fire spørringer per side uansett antall (personene, nivåene, tilgangene og innstillingene), ikke
 * flere per person (Codex F16).
 */
export async function prefsWith(env, site, key, { after = '', limit = MAX_PEOPLE } = {}) {
  const allow = Object.hasOwn(PREFS_WITH, site) ? PREFS_WITH[site] : null;
  if (!SITES.includes(site) || !KEY.test(String(key)) || !allow?.key.includes(key)) return { ok: false, people: [], next: null };
  const n = Math.min(Math.max(1, Math.floor(Number(limit)) || MAX_PEOPLE), MAX_PEOPLE);
  const from = typeof after === 'string' ? after.slice(0, 64) : '';
  try {
    const db = env.ACCOUNT_DB;
    const page = `SELECT p.id FROM people p WHERE p.id > ?3 AND p.id IN (SELECT person_id FROM prefs WHERE site = ?1 AND k = ?2)
      ORDER BY p.id LIMIT ?4`;
    const [ps, lv, gr, pr] = await db.batch([
      db.prepare(`SELECT p.id, p.level, p.sites, p.origin FROM people p WHERE p.id IN (${page}) ORDER BY p.id`).bind(site, key, from, n + 1),
      db.prepare('SELECT id, name, sort, rights FROM levels'),
      db.prepare(`SELECT person_id, rkey, allow FROM grants WHERE person_id IN (${page}) ORDER BY person_id, rkey`).bind(site, key, from, n),
      db.prepare(`SELECT person_id, k, v, updated_at FROM prefs WHERE site = ?1 AND person_id IN (${page})`).bind(site, key, from, n),
    ]);
    const rows = ps.results.slice(0, n);
    const levels = new Map(lv.results.map((l) => [l.id, { ...l, rights: parseList(l.rights) }]));
    const grants = new Map(), prefs = new Map();
    for (const g of gr.results) (grants.get(g.person_id) || grants.set(g.person_id, []).get(g.person_id)).push(g);
    for (const r of pr.results) {
      const o = prefs.get(r.person_id) || prefs.set(r.person_id, {}).get(r.person_id);
      if (!allow.keys.includes(r.k)) continue;
      try { o[r.k] = { v: JSON.parse(r.v), at: r.updated_at }; } catch { /* hoppes over */ }
    }
    const people = [];
    for (const p of rows) {
      const level = levels.get(p.level) || { id: 'basic', name: 'Basic', sort: 1, rights: [] };
      const ok = p.origin === 'eier' || effective(level, parseList(p.sites), grants.get(p.id) || []).sites.includes(site);
      if (ok) people.push({ id: p.id, prefs: prefs.get(p.id) || {} });
    }
    return { ok: true, people, next: ps.results.length > n ? rows.at(-1).id : null };
  } catch (e) { console.log(JSON.stringify({ msg: 'valg med nøkkel', ok: false, error: e?.name || 'Error' })); return { ok: false, people: [], next: null }; }
}

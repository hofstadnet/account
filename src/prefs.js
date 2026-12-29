// Innstillinger som følger personen mellom enheter: favoritter i Været, valgt område i Flyvær og lignende.
//
// Én rad per person, side og nøkkel (tabellen prefs). Verdien er en liten JSON-verdi som siden selv tolker. Konto vet
// ikke hva den betyr, sjekker bare formen og størrelsen. Siste skriving gjelder: siden har en kopi i nettleseren, slår
// sammen lista første gang en enhet logger inn og sender endringene videre (se README.md, «Innstillinger mellom enheter»).
// Ingen posisjoner, adresser eller fritekst om andre: det er sidens ansvar å bare sende valg (id-er, navn på områder).

import { SITES, personFor, effective, levelById, grantsFor, parseList } from './access.js';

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
 * Innstillingene på siden til alle som har nøkkelen key der og fortsatt har tilgang til siden: { ok, people: [{ id,
 * prefs }] }, for jobber uten innlogget person (varsler i nettleseren kvelden før i Været, beslutning 0005). Bare
 * personer som selv har lagret nøkkelen, høyst MAX_PEOPLE. Gir ingen adresser, navn eller nivå. Kaster aldri.
 */
export async function prefsWith(env, site, key) {
  if (!SITES.includes(site) || !KEY.test(String(key))) return { ok: false, people: [] };
  try {
    const db = env.ACCOUNT_DB;
    const { results } = await db.prepare(`SELECT p.id, p.level, p.sites, p.origin FROM people p
      WHERE p.id IN (SELECT person_id FROM prefs WHERE site = ?1 AND k = ?2) ORDER BY p.id LIMIT ?3`).bind(site, key, MAX_PEOPLE).all();
    const people = [];
    for (const p of results) {
      const ok = p.origin === 'eier' || effective(await levelById(db, p.level), parseList(p.sites), await grantsFor(db, p.id)).sites.includes(site);
      if (ok) people.push({ id: p.id, prefs: await getPrefs(db, p.id, site) });
    }
    return { ok: true, people };
  } catch (e) { console.log(JSON.stringify({ msg: 'valg med nøkkel', ok: false, error: e?.name || 'Error' })); return { ok: false, people: [] }; }
}

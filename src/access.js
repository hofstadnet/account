// Hvem som er hvem, og hva de får. Den eneste stedet tilgangen til Flylogg, Været og Status avgjøres.
//
// - Personen finnes ved SHA-256 av e-postadressen (små bokstaver). Selve adressen lagres aldri.
// - Eieren (OWNER_EMAIL, en hemmelighet) er alltid Admin med alle sider, også om tabellen er tom eller feil.
// - Rettighetene er nivåets liste, pluss unntakene som er gitt, minus de som er tatt bort. Admin har alle.
// - Sidene: flylogg, vaeret og status (status = Avansert; den åpne delen trenger ingen innlogging).

import { ensureSchema } from './store.js';

export const SITES = ['flylogg', 'vaeret', 'status', 'kunnskap'];
// Rettighetene sidene kjenner. Unntak for enkeltstasjoner skrives «station:<nummer>».
export const RIGHTS = ['history:all', 'forecast:all', 'thermal', 'api', 'mcp', 'private', 'webcam', 'clubflights', 'ask'];
export const RIGHT = /^(history:all|forecast:all|thermal|api|mcp|private|webcam|clubflights|ask|station:[0-9]{1,9})$/;

export const lower = (s) => String(s ?? '').trim().toLowerCase();
// Enkel sjekk uten regulære uttrykk som kan gå i lås (ReDoS): én @, ingen mellomrom eller skilletegn, punktum i domenet
export function isEmail(v) {
  const s = String(v ?? '');
  if (s.length < 5 || s.length > 254 || /[\s=;,]/.test(s)) return false;
  const at = s.indexOf('@');
  if (at < 1 || at !== s.lastIndexOf('@')) return false;
  const dom = s.slice(at + 1), dot = dom.lastIndexOf('.');
  return dot > 0 && dot < dom.length - 1;
}

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const emailHash = (email) => sha256(lower(email));
export const emailHint = (email) => {
  const [local, domain] = lower(email).split('@');
  return `${local.slice(0, 1)}…@${domain}`.slice(0, 80);
};
export const isOwner = (env, email) => !!email && String(env.OWNER_EMAIL || '').split(/[;,\n]/).map(lower).filter(Boolean).includes(lower(email));

export const parseList = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const cleanSites = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => SITES.includes(x)))].sort();

/**
 * Regner ut hva personen får. Ren funksjon, testet for seg.
 * level: { id, rights[] }, grants: [{ rkey, allow }]
 */
export function effective(level, sites, grants = []) {
  const admin = level?.id === 'admin';
  const allow = new Set(admin ? RIGHTS : (level?.rights || []).filter((r) => r !== '*'));
  const deny = [];
  for (const g of grants) {
    const key = g.rkey ?? g.right;
    if (g.allow) allow.add(key);
    else { allow.delete(key); deny.push(key); }
  }
  return {
    level: level?.id || 'basic',
    admin,
    sites: admin ? [...SITES] : cleanSites(sites),
    rights: [...allow].sort(),
    deny: [...new Set(deny)].sort(),
  };
}

const OWNER_ID = 'eier';

/** Personen for adressen, eller null. Eieren lages første gang. */
export async function personFor(env, email, now = Date.now()) {
  const db = env.ACCOUNT_DB;
  await ensureSchema(db);
  const hash = await emailHash(email);
  let p = await db.prepare('SELECT * FROM people WHERE email_hash = ?1').bind(hash).first();
  if (isOwner(env, email)) {
    if (!p) {
      await db.prepare(`INSERT OR IGNORE INTO people (id, email_hash, hint, name, level, sites, created_at, origin)
        VALUES (?1, ?2, ?3, ?4, 'admin', ?5, ?6, 'eier')`).bind(OWNER_ID, hash, emailHint(email), String(env.OWNER_NAME || 'Eier').slice(0, 80), JSON.stringify(SITES), now).run();
      p = await db.prepare('SELECT * FROM people WHERE email_hash = ?1').bind(hash).first();
    }
    return { ...(p || { id: OWNER_ID, name: 'Eier', hint: emailHint(email), sites: JSON.stringify(SITES) }), level: 'admin', owner: true };
  }
  return p;
}

export async function levelById(db, id) {
  const row = await db.prepare('SELECT id, name, sort, rights FROM levels WHERE id = ?1').bind(id).first();
  return row ? { ...row, rights: parseList(row.rights) } : { id: 'basic', name: 'Basic', sort: 1, rights: [] };
}

export async function grantsFor(db, personId) {
  const { results } = await db.prepare('SELECT rkey, allow FROM grants WHERE person_id = ?1 ORDER BY rkey').bind(personId).all();
  return results;
}

/** Alt om personen: { person, level, eff }. Null når adressen ikke har tilgang. */
export async function resolve(env, email, now = Date.now()) {
  const p = await personFor(env, email, now);
  if (!p) return null;
  const db = env.ACCOUNT_DB;
  const level = await levelById(db, p.level);
  const eff = effective(level, parseList(p.sites), await grantsFor(db, p.id));
  // Sist innlogget: høyst én skriving i timen per person
  if (!p.last_seen || now - p.last_seen > 3600e3) {
    await db.prepare('UPDATE people SET last_seen = ?2 WHERE id = ?1').bind(p.id, now).run();
  }
  return { person: p, level, eff };
}

/** Svaret sidene får: har personen tilgang til siden, og med hvilke rettigheter. */
export async function accessFor(env, email, site, now = Date.now()) {
  if (!SITES.includes(site)) return { allowed: false };
  if (!isEmail(lower(email))) return { allowed: false };
  const r = await resolve(env, email, now);
  if (!r || !r.eff.sites.includes(site)) return { allowed: false };
  return { allowed: true, id: r.person.id, name: r.person.name, owner: !!r.person.owner, level: { id: r.level.id, name: r.level.name }, admin: r.eff.admin, sites: r.eff.sites, rights: r.eff.rights, deny: r.eff.deny };
}

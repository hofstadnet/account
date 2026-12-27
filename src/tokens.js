// Tokener til API og MCP, felles for Flylogg, Været og Status.
//
// - Lages og trekkes tilbake i Konto › Tokener. Selve tokenet vises én gang; bare SHA-256 lagres.
// - Hvert token gjelder én eller flere sider. Standard er én side og bare lesing. Et token for flere sider kan mer hvis
//   det lekker, så det får høyst MULTI_MAX_DAYS dagers utløp.
// - Tokenet virker bare så lenge personen fortsatt har siden og retten «api» (eller «mcp» for MCP) på nivået sitt.
//   Det sjekkes på hvert kall (checkToken), så et lavere nivå eller en fjernet side stopper tokenet med en gang.
// - Tokener fra før Konto (origin «flylogg», «vaeret», «status») flyttes inn med sin ene side og samme hash, så de
//   virker videre uten å byttes.

import { ensureSchema, audit } from './store.js';
import { SITES, cleanSites, parseList, sha256, resolve, levelById, grantsFor, effective } from './access.js';

export const PREFIX = 'hn_';
export const DAYS = [7, 30, 90, 365];
export const MULTI_MAX_DAYS = 90;
export const MAX_TOKENS = 20;
const DAY = 864e5;

const b64url = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const newId = () => 't' + b64url(crypto.getRandomValues(new Uint8Array(9)));

export async function listTokens(db, personId, now = Date.now()) {
  await ensureSchema(db);
  const { results } = await db.prepare(`SELECT id, name, sites, write, created_at, expires_at, last_used, origin
    FROM tokens WHERE person_id = ?1 ORDER BY created_at DESC`).bind(personId).all();
  return results.map((t) => ({ ...t, sites: parseList(t.sites), write: !!t.write, expired: t.expires_at <= now }));
}

/** Lager et token. Gir { token } med selve tokenet, eller { error }. */
export async function createToken(db, who, input, now = Date.now()) {
  await ensureSchema(db);
  const name = String(input?.name ?? '').trim().slice(0, 60);
  const sites = cleanSites(input?.sites);
  const days = Number(input?.days);
  if (!name) return { error: 'Gi tokenet et navn' };
  if (!sites.length) return { error: 'Velg minst én side' };
  if (sites.some((s) => !who.eff.sites.includes(s))) return { error: 'Du har ikke tilgang til alle sidene du valgte' };
  if (!who.eff.rights.includes('api') && !who.eff.rights.includes('mcp')) return { error: 'Nivået ditt har ikke API' };
  if (!DAYS.includes(days)) return { error: 'Ugyldig utløp' };
  if (sites.length > 1 && days > MULTI_MAX_DAYS) return { error: `Et token for flere sider kan vare høyst ${MULTI_MAX_DAYS} dager` };
  const n = await db.prepare('SELECT COUNT(*) AS n FROM tokens WHERE person_id = ?1 AND expires_at > ?2').bind(who.person.id, now).first();
  if ((n?.n || 0) >= MAX_TOKENS) return { error: `Du kan ha høyst ${MAX_TOKENS} tokener` };
  // Skriving gis ikke ennå: ingen av sidene har skriving med token
  const token = PREFIX + b64url(crypto.getRandomValues(new Uint8Array(32)));
  const id = newId();
  await db.prepare(`INSERT INTO tokens (id, hash, person_id, name, sites, write, created_at, expires_at)
    VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)`).bind(id, await sha256(token), who.person.id, name, JSON.stringify(sites), now, now + days * DAY).run();
  await audit(db, who.person.id, 'token.ny', id, { sites, days }, now);
  return { token, id };
}

export async function deleteToken(db, who, id, now = Date.now()) {
  await ensureSchema(db);
  const t = await db.prepare('SELECT person_id FROM tokens WHERE id = ?1').bind(String(id)).first();
  if (!t || (t.person_id !== who.person.id && !who.eff.admin)) return false;
  await db.prepare('DELETE FROM tokens WHERE id = ?1').bind(String(id)).run();
  await audit(db, who.person.id, 'token.slettet', String(id), null, now);
  return true;
}

/**
 * Sjekker et token for en side. kind: «api» eller «mcp». Gir { allowed, id, email_hash, level, rights, deny, write } eller
 * { allowed: false }. Endrer bare last_used (høyst én gang i minuttet per token).
 */
export async function checkToken(env, token, site, kind = 'api', now = Date.now()) {
  token = String(token ?? '');
  if (!SITES.includes(site) || token.length < 20 || token.length > 200) return { allowed: false };
  const db = env.ACCOUNT_DB;
  await ensureSchema(db);
  const t = await db.prepare('SELECT * FROM tokens WHERE hash = ?1').bind(await sha256(token)).first();
  if (!t || t.expires_at <= now || !parseList(t.sites).includes(site)) return { allowed: false };
  const p = await db.prepare('SELECT * FROM people WHERE id = ?1').bind(t.person_id).first();
  if (!p) return { allowed: false };
  const level = await levelById(db, p.level);
  const eff = effective(level, parseList(p.sites), await grantsFor(db, p.id));
  if (!eff.sites.includes(site) || !eff.rights.includes(kind === 'mcp' ? 'mcp' : 'api')) return { allowed: false };
  if (!t.last_used || now - t.last_used > 60e3) await db.prepare('UPDATE tokens SET last_used = ?2 WHERE id = ?1').bind(t.id, now).run();
  // email_hash (SHA-256 av adressen) lar siden finne sin egen bruker, uten at adressen sendes.
  return { allowed: true, id: p.id, email_hash: p.email_hash, token: t.id, level: { id: level.id, name: level.name }, rights: eff.rights, deny: eff.deny, write: !!t.write };
}

/** For Konto-siden: hvem er innlogget. */
export const whoFor = (env, email, now) => resolve(env, email, now);

/** Rydder tokener som gikk ut for mer enn 30 dager siden. */
export async function cleanTokens(db, now = Date.now()) {
  await ensureSchema(db);
  await db.prepare('DELETE FROM tokens WHERE expires_at < ?1').bind(now - 30 * DAY).run();
}

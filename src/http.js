// Konto-siden og API-et bak den. Konto har ingen egen adresse: Flylogg, Været og Status sender /konto/* og
// /api/konto/* hit over service binding (AccountApi.handle), etter at de selv har sjekket JWT-en fra Access.
// Avsenderen sier hvem som er logget inn ({ email, site }). Ingen kan nå Konto uten en slik binding.
//
// - /konto/…: skallet (HTML, JS, CSS) fra public/, med egen streng CSP.
// - /api/konto/me, /tokens: for den innloggede.
// - /api/konto/prefs: innstillinger som følger den innloggede mellom enheter, per side (src/prefs.js).
// - /api/konto/varsler: varslene fra alle delene personen har, av og på (src/alerts.js).
// - /api/konto/meld: «Meld fra» fra den innloggede (src/reports.js).
// - /api/konto/admin/…: bare Admin. Personer, nivåer, loggen og meldingene.
// Skriving krever JSON og samme opprinnelse. Loggene får aldri adresser, tokener eller innhold fra forespørselen.

import { ensureSchema, audit, LEVEL_IDS } from './store.js';
import { SITES, RIGHT, isEmail, lower, emailHash, emailHint, cleanSites, parseList, resolve, isOwner } from './access.js';
import { getPrefs, setPref } from './prefs.js';
import { listFor, setAlert } from './alerts.js';
import { createReport, listReports, newCount, setStatus, deleteReport, imageResponse, deletePersonReports, ownReports, MAX_BODY } from './reports.js';
import { listTokens, createToken, deleteToken, DAYS, MULTI_MAX_DAYS } from './tokens.js';

const SEC = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
  'Cross-Origin-Opener-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
};
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; "
  + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";

// Den samlede siden (hofstadnet/app) spør Konto direkte med site «app»: hvem man er (sidene personen har) og egne
// innstillinger (forsiden), aldri tokener, eksport eller admin. Den slipper inn den som har minst én side. «app» er ikke
// en side man får kryss for (SITES), bare et eget rom for innstillingene.
export const APP_SITE = 'app';
const APP_PATHS = /^\/(me|meld|prefs|prefs\/[A-Za-z0-9]{1,40})$/;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...SEC } });
const err = (status, error) => json({ ok: false, error }, status);

// Den samlede siden (APP_ORIGINS, hofstadnet/app beslutning 0002) viser delene under en sti over service binding. Der
// kommer skrivingen fra app.hofstad.net, mens adressen Konto ser, er delens egen.
export function sameSiteWrite(req, env = {}) {
  const site = req.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin') return false;
  const origin = req.headers.get('Origin');
  const apps = String(env.APP_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (origin && origin !== new URL(req.url).origin && !apps.includes(origin)) return false;
  if (req.method === 'DELETE') return true;
  return (req.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json');
}

async function body(req, max = 8192) {
  const t = await req.text();
  if (t.length > max) throw Object.assign(new Error('for stor'), { status: 413 });
  try { return JSON.parse(t || '{}'); } catch { throw Object.assign(new Error('ugyldig JSON'), { status: 400 }); }
}

const levelOut = (l) => ({ id: l.id, name: l.name, sort: l.sort, rights: parseList(l.rights) });

async function people(db) {
  const { results } = await db.prepare(`SELECT p.id, p.hint, p.name, p.level, p.sites, p.created_at, p.last_seen, p.origin,
    (SELECT json_group_array(json_object('right', g.rkey, 'allow', g.allow)) FROM grants g WHERE g.person_id = p.id) AS grants
    FROM people p ORDER BY p.level = 'admin' DESC, p.name COLLATE NOCASE`).all();
  return results.map((p) => ({ ...p, sites: parseList(p.sites), grants: parseList(p.grants) }));
}

/** Setter nivå, sider, navn og unntak. Gir en feilmelding eller null. */
async function updatePerson(db, who, id, input, now) {
  const p = await db.prepare('SELECT * FROM people WHERE id = ?1').bind(id).first();
  if (!p) return 'Fant ikke personen';
  if (p.origin === 'eier') return 'Eieren er alltid Admin og kan ikke endres her';
  const sets = [], args = [id];
  if (input.level !== undefined) {
    if (!LEVEL_IDS.includes(input.level)) return 'Ukjent nivå';
    args.push(input.level); sets.push(`level = ?${args.length}`);
  }
  if (input.sites !== undefined) { args.push(JSON.stringify(cleanSites(input.sites))); sets.push(`sites = ?${args.length}`); }
  if (input.name !== undefined) { args.push(String(input.name).trim().slice(0, 80)); sets.push(`name = ?${args.length}`); }
  if (input.grants !== undefined) {
    if (!Array.isArray(input.grants) || input.grants.length > 200) return 'Ugyldige unntak';
    for (const g of input.grants) if (!RIGHT.test(String(g?.right))) return 'Ukjent rettighet i unntakene';
  }
  if (sets.length) await db.prepare(`UPDATE people SET ${sets.join(', ')} WHERE id = ?1`).bind(...args).run();
  if (input.grants !== undefined) {
    await db.batch([
      db.prepare('DELETE FROM grants WHERE person_id = ?1').bind(id),
      ...input.grants.map((g) => db.prepare('INSERT OR REPLACE INTO grants (person_id, rkey, allow, created_at) VALUES (?1, ?2, ?3, ?4)')
        .bind(id, String(g.right), g.allow ? 1 : 0, now)),
    ]);
  }
  await audit(db, who.person.id, 'person.endret', id, { level: input.level, sites: input.sites && cleanSites(input.sites), grants: input.grants?.length }, now);
  return null;
}

/**
 * «Last ned alt ditt»: alt Konto har om den innloggede, til konto.json i ZIP-en som Konto-siden lager. Ingen
 * sjekksummer av adressen eller tokenene, og ingenting om andre: loggen har bare det som er gjort med kontoen din, og
 * hvem som gjorde det står som «deg» eller «admin».
 */
export async function exportOf(db, me, now = Date.now()) {
  const p = me.person;
  const { results: g } = await db.prepare('SELECT rkey, allow, created_at FROM grants WHERE person_id = ?1 ORDER BY rkey').bind(p.id).all();
  const { results: pr } = await db.prepare('SELECT site, k, v, updated_at FROM prefs WHERE person_id = ?1 ORDER BY site, k').bind(p.id).all();
  const prefs = {};
  for (const r of pr) { try { (prefs[r.site] ||= {})[r.k] = { v: JSON.parse(r.v), at: r.updated_at }; } catch { /* hoppes over */ } }
  const { results: log } = await db.prepare('SELECT at, actor, action FROM log WHERE target = ?1 ORDER BY at DESC LIMIT 500').bind(p.id).all();
  return {
    ok: true, format: 'konto-eksport', v: 1, exported: new Date(now).toISOString(),
    person: { id: p.id, name: p.name, hint: p.hint, level: { id: me.level.id, name: me.level.name }, sites: me.eff.sites,
      owner: !!p.owner, created_at: p.created_at ?? null, last_seen: p.last_seen ?? null },
    rights: me.eff.rights, deny: me.eff.deny, admin: me.eff.admin,
    grants: g.map((x) => ({ right: x.rkey, allow: !!x.allow, created_at: x.created_at })),
    prefs,
    tokens: (await listTokens(db, p.id, now)).map(({ id, name, sites, write, created_at, expires_at, last_used, expired }) => ({ id, name, sites, write, created_at, expires_at, last_used, expired })),
    log: log.map((x) => ({ at: x.at, action: x.action, by: x.actor === p.id ? 'deg' : 'admin' })),
    reports: await ownReports(db, p.id),
  };
}

/**
 * Svarer på en forespørsel under /konto/ eller /api/konto/. who = { email, site } fra siden som sendte den.
 * Gir alltid et svar.
 */
export async function handle(req, env, who, now = Date.now()) {
  const url = new URL(req.url);
  const path = url.pathname;
  const db = env.ACCOUNT_DB;

  if (path === '/konto' || path.startsWith('/konto/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return err(405, 'Bare lesing');
    if (!env.ASSETS) return err(404, 'Fant ikke');
    if (path === '/konto') return Response.redirect(new URL('/konto/', url).toString(), 308);
    let file = path.replace(/^\/konto\/?/, '/');
    if (file === '/' || /^\/(tokener|admin)\/?$/.test(file)) file = '/index.html';
    if (!/^\/(shell\/)?[a-z0-9-]{1,40}\.(html|js|css)$/.test(file) && !/^\/shell\/v1\/(fonts\/)?[a-z0-9-]{1,40}\.(js|css|woff2)$/.test(file)) return err(404, 'Fant ikke');
    const r = await env.ASSETS.fetch(new Request(new URL(file, 'https://konto.invalid').toString()));
    if (!r.ok) return err(404, 'Fant ikke');
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(SEC)) h.set(k, v);
    h.set('Content-Security-Policy', CSP);
    // Skriftene har sjekksum i adressen (fonts.css) og endres aldri under samme navn
    if (file.endsWith('.woff2')) h.set('Cache-Control', 'public, max-age=31536000, immutable');
    else if (file !== '/index.html') h.set('Cache-Control', 'public, max-age=300');
    return new Response(r.body, { status: 200, headers: h });
  }

  if (!path.startsWith('/api/konto/')) return err(404, 'Fant ikke');
  const app = who?.site === APP_SITE;
  if (!(app || SITES.includes(who?.site)) || !isEmail(lower(who?.email))) return err(401, 'Ikke innlogget');
  const sub = path.slice('/api/konto'.length);
  if (app && !APP_PATHS.test(sub)) return err(404, 'Fant ikke');
  await ensureSchema(db);
  const me = await resolve(env, who.email, now);
  if (!me || !(app ? me.eff.sites.length > 0 : me.eff.sites.includes(who.site))) return err(403, 'Ingen tilgang');
  if (req.method !== 'GET' && !sameSiteWrite(req, env)) return err(403, 'Bare fra samme side');

  try {
    if (sub === '/me' && req.method === 'GET') {
      return json({ ok: true, id: me.person.id, name: me.person.name, hint: me.person.hint, owner: !!me.person.owner,
        level: { id: me.level.id, name: me.level.name }, admin: me.eff.admin, sites: me.eff.sites, rights: me.eff.rights, deny: me.eff.deny,
        ...(me.eff.admin ? { reports: await newCount(db) } : {}) });
    }
    if (sub === '/meld' && req.method === 'POST') {
      const r = await createReport(db, me, who.site, await body(req, MAX_BODY), now);
      return r.error ? err(r.status, r.error) : json(r);
    }
    if (sub === '/eksport' && req.method === 'GET') return json(await exportOf(db, me, now));
    if (sub === '/tokens' && req.method === 'GET') return json({ ok: true, tokens: await listTokens(db, me.person.id, now), days: DAYS, multiMaxDays: MULTI_MAX_DAYS, api: me.eff.rights.includes('api') || me.eff.rights.includes('mcp') });
    if (sub === '/tokens' && req.method === 'POST') {
      const r = await createToken(db, me, await body(req), now);
      return r.error ? err(400, r.error) : json({ ok: true, ...r });
    }
    if (sub === '/prefs' && req.method === 'GET') return json({ ok: true, id: me.person.id, site: who.site, prefs: await getPrefs(db, me.person.id, who.site) });
    const pk = sub.match(/^\/prefs\/([A-Za-z0-9]{1,40})$/);
    if (pk && (req.method === 'PUT' || req.method === 'DELETE')) {
      const v = req.method === 'DELETE' ? null : (await body(req)).v;
      const r = await setPref(db, me.person.id, who.site, pk[1], v, now);
      return r.error ? err(r.status, r.error) : json({ ok: true, at: r.at });
    }
    if (sub === '/varsler' && req.method === 'GET') return json(await listFor(db, me));
    const vk = sub.match(/^\/varsler\/([a-z]{2,20})$/);
    if (vk && req.method === 'PUT') {
      const r = await setAlert(db, me, vk[1], (await body(req)).on, now);
      return r.error ? err(r.status, r.error) : json(r);
    }
    const td = sub.match(/^\/tokens\/(t[A-Za-z0-9_-]{8,20})$/);
    if (td && req.method === 'DELETE') return (await deleteToken(db, me, td[1], now)) ? json({ ok: true }) : err(404, 'Fant ikke tokenet');

    if (!sub.startsWith('/admin/')) return err(404, 'Fant ikke');
    if (!me.eff.admin) return err(403, 'Bare for Admin');

    if (sub === '/admin/people' && req.method === 'GET') {
      const { results } = await db.prepare('SELECT id, name, sort, rights FROM levels ORDER BY sort').all();
      return json({ ok: true, people: await people(db), levels: results.map(levelOut), sites: SITES });
    }
    if (sub === '/admin/people' && req.method === 'POST') {
      const b = await body(req);
      const email = lower(b.email);
      if (!isEmail(email)) return err(400, 'Skriv e-postadressen til Google-kontoen');
      const level = LEVEL_IDS.includes(b.level) ? b.level : 'basic';
      if (level === 'admin' && !me.person.owner) return err(403, 'Bare eieren kan gi Admin');
      const id = 'p' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
      const hash = await emailHash(email);
      const r = await db.prepare(`INSERT OR IGNORE INTO people (id, email_hash, hint, name, level, sites, created_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`).bind(id, hash, emailHint(email), String(b.name || email.split('@')[0]).trim().slice(0, 80), level, JSON.stringify(cleanSites(b.sites)), now).run();
      if (!r.meta?.changes && r.meta !== undefined) return err(409, 'Personen finnes alt');
      await audit(db, me.person.id, 'person.ny', id, { level, sites: cleanSites(b.sites) }, now);
      return json({ ok: true, id });
    }
    const pm = sub.match(/^\/admin\/people\/([a-z0-9]{2,20})$/);
    // Bare eieren endrer eller fjerner en annen Admin, så en Admin ikke kan ta fra eller gi seg selv mer
    if (pm && (req.method === 'PATCH' || req.method === 'DELETE') && !me.person.owner) {
      const t = await db.prepare('SELECT level FROM people WHERE id = ?1').bind(pm[1]).first();
      if (t?.level === 'admin') return err(403, 'Bare eieren kan endre en Admin');
    }
    if (pm && req.method === 'PATCH') {
      const b = await body(req);
      if (b.level === 'admin' && !me.person.owner) return err(403, 'Bare eieren kan gi Admin');
      const e = await updatePerson(db, me, pm[1], b, now);
      return e ? err(400, e) : json({ ok: true });
    }
    if (pm && req.method === 'DELETE') {
      const p = await db.prepare('SELECT origin FROM people WHERE id = ?1').bind(pm[1]).first();
      if (!p) return err(404, 'Fant ikke personen');
      if (p.origin === 'eier') return err(400, 'Eieren kan ikke fjernes');
      await db.batch([
        db.prepare('DELETE FROM tokens WHERE person_id = ?1').bind(pm[1]),
        db.prepare('DELETE FROM grants WHERE person_id = ?1').bind(pm[1]),
        db.prepare('DELETE FROM prefs WHERE person_id = ?1').bind(pm[1]),
        ...deletePersonReports(db, pm[1]),
        db.prepare('DELETE FROM people WHERE id = ?1').bind(pm[1]),
      ]);
      await audit(db, me.person.id, 'person.fjernet', pm[1], null, now);
      return json({ ok: true });
    }
    const lm = sub.match(/^\/admin\/levels\/([a-z]{3,10})$/);
    if (lm && req.method === 'PATCH') {
      // Innholdet i nivåene gjelder alle, så bare eieren endrer det
      if (!me.person.owner) return err(403, 'Bare eieren kan endre nivåene');
      if (!LEVEL_IDS.includes(lm[1]) || lm[1] === 'admin') return err(400, 'Nivået kan ikke endres');
      const b = await body(req);
      const name = String(b.name ?? '').trim().slice(0, 30);
      const rights = Array.isArray(b.rights) ? [...new Set(b.rights.map(String))] : null;
      if (!name || !rights || rights.some((r) => !RIGHT.test(r))) return err(400, 'Ugyldig navn eller rettigheter');
      await db.prepare('UPDATE levels SET name = ?2, rights = ?3 WHERE id = ?1').bind(lm[1], name, JSON.stringify(rights)).run();
      await audit(db, me.person.id, 'nivå.endret', lm[1], { rights }, now);
      return json({ ok: true });
    }
    if (sub === '/admin/meldinger' && req.method === 'GET') return json(await listReports(db, { status: url.searchParams.get('status') || '' }));
    const mm = sub.match(/^\/admin\/meldinger\/(m[a-f0-9]{14})(\/bilde)?$/);
    if (mm && mm[2] && req.method === 'GET') return (await imageResponse(db, mm[1], { ...SEC, 'Cache-Control': 'private, no-store' })) || err(404, 'Fant ikke bildet');
    if (mm && !mm[2] && req.method === 'PATCH') {
      const r = await setStatus(db, mm[1], (await body(req)).status, now);
      return r.error ? err(r.status, r.error) : json(r);
    }
    if (mm && !mm[2] && req.method === 'DELETE') {
      const r = await deleteReport(db, mm[1]);
      if (!r.error) await audit(db, me.person.id, 'melding.slettet', mm[1], null, now);
      return r.error ? err(r.status, r.error) : json(r);
    }
    if (sub === '/admin/log' && req.method === 'GET') {
      const { results } = await db.prepare('SELECT at, actor, action, target, detail FROM log ORDER BY at DESC LIMIT 200').all();
      return json({ ok: true, log: results });
    }
    return err(404, 'Fant ikke');
  } catch (e) {
    if (e?.status) return err(e.status, e.message);
    throw e;
  }
}

export { isOwner };

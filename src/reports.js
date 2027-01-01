// «Meld fra»: tilbakemeldinger fra knappen i fellespakken (public/shell/v1/report.js) på alle delene og app.hofstad.net.
//
// Personen skriver hva som er feil eller kan bli bedre der det skjer. Med følger adressen til siden (uten spørrestreng),
// hvilken del, skjermstørrelsen, en kort nettleserbeskrivelse («Safari på iOS», aldri hele nettleserstrengen), lys eller
// mørk visning og, hvis personen vil, et skjermbilde av det som vises. Personen ser skjermbildet før sending og kan ta
// det bort. Bare Admin leser meldingene (Konto › Admin › Meldinger).
//
// Tabellene (D1): reports (meldingen) og report_images (skjermbildet som JPEG eller PNG, høyst MAX_IMAGE). Skjermbildene
// slettes etter IMAGE_DAYS dager, meldingene etter REPORT_DAYS dager, og alt når personen fjernes. Ikke med i
// sikkerhetskopien: meldingene er arbeidslister, ikke data personen trenger tilbake.
// Loggene får aldri teksten, adressen eller bildet. Skjermbildet lagres uten metadata (src/metaclean.js).

import { cleanImage } from './metaclean.js';

export const KINDS = ['feil', 'forslag', 'annet'];
export const STATUSES = ['ny', 'sett', 'løst'];
export const MAX_TEXT = 4000;
export const MAX_IMAGE = 1_500_000; // byte etter base64
export const MAX_BODY = 2_200_000; // tegn i JSON-en
export const PER_DAY = 20;
export const IMAGE_DAYS = 90;
export const REPORT_DAYS = 365;
const DAY = 86400000;

export const TABLES = [
  `CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY, person_id TEXT NOT NULL, at INTEGER NOT NULL, site TEXT NOT NULL, part TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, text TEXT NOT NULL, view TEXT NOT NULL DEFAULT '',
    browser TEXT NOT NULL DEFAULT '', theme TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ny',
    image INTEGER NOT NULL DEFAULT 0, status_at INTEGER)`,
  'CREATE INDEX IF NOT EXISTS reports_at ON reports (at)',
  'CREATE INDEX IF NOT EXISTS reports_person ON reports (person_id, at)',
  'CREATE TABLE IF NOT EXISTS report_images (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, at INTEGER NOT NULL)',
];

const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);

/** Adressen uten spørrestreng og med bare http(s). Tom når den ikke er en adresse. */
export function cleanUrl(v) {
  try {
    const u = new URL(String(v || ''));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    u.search = ''; u.username = ''; u.password = '';
    return u.href.slice(0, 500);
  } catch { return ''; }
}

const b64bytes = (s) => { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

/**
 * Skjermbildet fra data-adressen: bare JPEG og PNG, sjekket på de første bytene og vasket for metadata
 * (src/metaclean.js), selv om nettleseren tegner det selv. null uten bilde, { error } ved feil.
 */
export function parseImage(v) {
  if (v == null || v === '') return null;
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(v));
  if (!m) return { error: 'Skjermbildet har feil form' };
  if (m[2].length > MAX_IMAGE) return { error: 'Skjermbildet er for stort' };
  let data;
  try { data = b64bytes(m[2]); } catch { return { error: 'Skjermbildet har feil form' }; }
  const jpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  const png = data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  if (!(m[1] === 'image/jpeg' ? jpeg : png)) return { error: 'Skjermbildet har feil form' };
  const clean = cleanImage(data);
  if (!clean || clean.type !== m[1]) return { error: 'Skjermbildet har feil form' };
  return { type: m[1], data: clean.bytes };
}

/** Lagrer en melding fra den innloggede. Gir { ok, id } eller { error, status }. */
export async function createReport(db, me, site, input, now = Date.now()) {
  const text = clip(input?.text, MAX_TEXT);
  if (!text) return { error: 'Skriv hva som er feil eller kan bli bedre', status: 400 };
  const kind = KINDS.includes(input?.kind) ? input.kind : 'annet';
  const img = parseImage(input?.image);
  if (img?.error) return { error: img.error, status: 400 };
  const n = await db.prepare('SELECT COUNT(*) AS n FROM reports WHERE person_id = ?1 AND at > ?2').bind(me.person.id, now - DAY).first();
  if ((n?.n || 0) >= PER_DAY) return { error: `Du har sendt ${PER_DAY} meldinger det siste døgnet. Prøv igjen i morgen.`, status: 429 };
  const id = 'm' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  const theme = input?.theme === 'light' || input?.theme === 'dark' ? input.theme : '';
  const part = /^[a-z]{2,20}$/.test(String(input?.part || '')) ? input.part : '';
  const stmts = [db.prepare(`INSERT INTO reports (id, person_id, at, site, part, url, kind, text, view, browser, theme, image)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`).bind(id, me.person.id, now, site, part, cleanUrl(input?.url), kind, text,
    clip(input?.view, 20), clip(input?.browser, 60), theme, img ? 1 : 0)];
  if (img) stmts.push(db.prepare('INSERT INTO report_images (id, type, data, at) VALUES (?1, ?2, ?3, ?4)').bind(id, img.type, img.data, now));
  await db.batch(stmts);
  return { ok: true, id };
}

/** Meldingene til Admin, nyeste først, med navnet til den som sendte. status: bare de med den statusen. */
export async function listReports(db, { status = '', limit = 200 } = {}) {
  const only = STATUSES.includes(status) ? status : '';
  const { results } = await db.prepare(`SELECT r.id, r.at, r.site, r.part, r.url, r.kind, r.text, r.view, r.browser, r.theme, r.status,
    r.status_at, r.image, r.person_id, p.name, p.level FROM reports r LEFT JOIN people p ON p.id = r.person_id
    ${only ? 'WHERE r.status = ?1' : ''} ORDER BY r.at DESC LIMIT ${Math.min(500, Math.max(1, limit | 0))}`).bind(...(only ? [only] : [])).all();
  const { results: c } = await db.prepare('SELECT status, COUNT(*) AS n FROM reports GROUP BY status').all();
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const x of c) counts[x.status] = x.n;
  return {
    ok: true, counts,
    reports: results.map((r) => ({ id: r.id, at: r.at, site: r.site, part: r.part, url: r.url, kind: r.kind, text: r.text, view: r.view,
      browser: r.browser, theme: r.theme, status: r.status, status_at: r.status_at, image: !!r.image,
      person: { id: r.person_id, name: r.name || 'Fjernet person', level: r.level || null } })),
  };
}

/** Antall nye meldinger, til Admin-knappen i menyen. */
export async function newCount(db) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM reports WHERE status = 'ny'").first();
  return r?.n || 0;
}

export async function setStatus(db, id, status, now = Date.now()) {
  if (!STATUSES.includes(status)) return { error: 'Ukjent status', status: 400 };
  const r = await db.prepare('UPDATE reports SET status = ?2, status_at = ?3 WHERE id = ?1').bind(id, status, now).run();
  return r.meta?.changes === 0 ? { error: 'Fant ikke meldingen', status: 404 } : { ok: true };
}

export async function deleteReport(db, id) {
  const [r] = await db.batch([
    db.prepare('DELETE FROM reports WHERE id = ?1').bind(id),
    db.prepare('DELETE FROM report_images WHERE id = ?1').bind(id),
  ]);
  return r.meta?.changes === 0 ? { error: 'Fant ikke meldingen', status: 404 } : { ok: true };
}

/** Skjermbildet som svar, eller null. */
export async function imageResponse(db, id, headers) {
  const r = await db.prepare('SELECT type, data FROM report_images WHERE id = ?1').bind(id).first();
  if (!r) return null;
  const data = r.data instanceof ArrayBuffer || ArrayBuffer.isView(r.data) ? r.data : new Uint8Array(r.data);
  return new Response(data, { headers: { ...headers, 'Content-Type': r.type === 'image/png' ? 'image/png' : 'image/jpeg', 'Content-Disposition': 'inline' } });
}

/** Alt som hører til personen (når personen fjernes). */
export const deletePersonReports = (db, personId) => [
  db.prepare('DELETE FROM report_images WHERE id IN (SELECT id FROM reports WHERE person_id = ?1)').bind(personId),
  db.prepare('DELETE FROM reports WHERE person_id = ?1').bind(personId),
];

/** Meldingene personen selv har sendt, til «Last ned alt ditt» (uten skjermbildene). */
export async function ownReports(db, personId) {
  const { results } = await db.prepare('SELECT at, site, part, url, kind, text, status, image FROM reports WHERE person_id = ?1 ORDER BY at DESC LIMIT 500').bind(personId).all();
  return results.map((r) => ({ at: r.at, site: r.site, part: r.part, url: r.url, kind: r.kind, text: r.text, status: r.status, image: !!r.image }));
}

/** Nattlig rydding: skjermbilder eldre enn IMAGE_DAYS, meldinger eldre enn REPORT_DAYS. */
export async function cleanReports(db, now = Date.now()) {
  await db.batch([
    db.prepare('DELETE FROM report_images WHERE at < ?1').bind(now - IMAGE_DAYS * DAY),
    db.prepare('UPDATE reports SET image = 0 WHERE image = 1 AND at < ?1').bind(now - IMAGE_DAYS * DAY),
    db.prepare('DELETE FROM report_images WHERE id IN (SELECT id FROM reports WHERE at < ?1)').bind(now - REPORT_DAYS * DAY),
    db.prepare('DELETE FROM reports WHERE at < ?1').bind(now - REPORT_DAYS * DAY),
  ]);
}

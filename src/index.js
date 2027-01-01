// Konto for hofstad.net (Worker hofstadnet-account): personer, nivåer, tilgang per side og tokener til API og MCP.
//
// Ingen offentlig adresse. Flylogg, Været og Status bruker Konto over service binding (entrypoint AccountApi):
// - access(email, site): har personen tilgang til siden, og med hvilke rettigheter. Sidene husker et ja høyst 60 s.
// - checkToken(token, site, kind): for API og MCP på sidene.
// - handle(request, { email, site }): Konto-siden /konto/ og API-et /api/konto/ på sidene. Den samlede siden
//   (hofstadnet/app) bruker site «app» for hvem man er og forsideoppsettet (src/http.js, beslutning 0007). Konto sjekker JWT-en fra
//   Access i forespørselen selv (src/jwt.js) og stoler ikke på e-postadressen siden sender.
// - ownerPrefs(site): innstillingene til eieren på siden, for jobber uten innlogget person (e-posten til eieren
//   kvelden før i Været). Bare eieren, aldri andre personer (beslutning 0004).
// - prefsWith(site, key, { after, limit }): innstillingene til dem som selv har lagret nøkkelen og har tilgang til siden,
//   uten adresser eller navn, side for side med markøren next (varsler i nettleseren kvelden før i Været, beslutning 0005).
// Svarer ikke Konto, slipper sidene bare inn eieren (OWNER_EMAIL hos dem). Tilgang åpnes aldri for flere.
// Logger har aldri adresser, tokener eller innhold fra forespørselen. Bare hva som skjedde og status.

import { WorkerEntrypoint } from 'cloudflare:workers';
import { accessFor } from './access.js';
import { checkToken, cleanTokens } from './tokens.js';
import { handle } from './http.js';
import { ownerPrefs, prefsWith } from './prefs.js';
import { verifiedWho } from './jwt.js';
import { backup } from './backup.js';
import { report } from './status.js';
import { cleanReports } from './reports.js';

const fail = (msg, e) => console.log(JSON.stringify({ msg, ok: false, error: e?.name || 'Error' }));
const err500 = () => new Response('{"ok":false,"error":"feil i tjenesten"}', { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default {
  // Ingen ruter: alt som kommer hit uten binding, avvises. Bare lokalt (wrangler dev på localhost) vises Konto-siden
  // for testbrukeren i DEV_USER (.dev.vars), som om Flylogg hadde sendt den.
  async fetch(req, env) {
    const url = new URL(req.url);
    if (env.DEV_USER && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      try { return await handle(req, env, { email: env.DEV_USER, site: env.DEV_SITE || 'flylogg' }); } catch (e) { fail('konto', e); return err500(); }
    }
    return new Response('Fant ikke', { status: 404 });
  },
  // Hver time: sammendrag til Status. Kl. 03 UTC også rydding av tokener og sikkerhetskopi.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(nightly(env, event.scheduledTime).then(() => report(env, event.scheduledTime)).then((r) => { if (r.ok === false) fail('status', { name: r.error }); }));
  },
};

async function nightly(env, now) {
  if (new Date(now).getUTCHours() !== 3) return;
  const db = env.ACCOUNT_DB;
  try { await cleanTokens(db, now); await setJob(db, 'cleanup', now, true); } catch (e) { fail('rydding', e); await setJob(db, 'cleanup', now, false).catch(() => {}); }
  try { await cleanReports(db, now); } catch (e) { fail('meldinger', e); }
  try { await backup(env, now); } catch (e) { fail('kopi', e); }
}
const setJob = (db, k, at, ok) => db.prepare('INSERT INTO app_kv (k, v) VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = excluded.v').bind(k, JSON.stringify({ at, ok })).run();

// Alle Workers i kontoen kan lage en service binding hit, ikke bare Flylogg, Været og Status. access() og checkToken()
// gir bare svar. handle() kan endre og lage ting for en person, og bruker derfor bare e-posten i JWT-en (src/jwt.js).
export class AccountApi extends WorkerEntrypoint {
  async access(email, site) {
    try { return { ok: true, ...(await accessFor(this.env, email, site)) }; } catch (e) { fail('tilgang', e); return { ok: false, allowed: false }; }
  }
  async checkToken(token, site, kind = 'api') {
    try { return { ok: true, ...(await checkToken(this.env, token, site, kind)) }; } catch (e) { fail('token', e); return { ok: false, allowed: false }; }
  }
  async handle(request, who) {
    try { return await handle(request, this.env, await verifiedWho(request, this.env, who)); } catch (e) { fail('konto', e); return err500(); }
  }
  async ownerPrefs(site) {
    return ownerPrefs(this.env, site);
  }
  async prefsWith(site, key, opts = {}) {
    return prefsWith(this.env, site, key, { after: opts?.after, limit: opts?.limit });
  }
}

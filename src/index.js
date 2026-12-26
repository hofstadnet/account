// Konto for hofstad.net (Worker hofstadnet-account): personer, nivåer, tilgang per side og tokener til API og MCP.
//
// Ingen offentlig adresse. Flylogg, Været og Status bruker Konto over service binding (entrypoint AccountApi):
// - access(email, site): har personen tilgang til siden, og med hvilke rettigheter. Sidene husker et ja høyst 60 s.
// - checkToken(token, site, kind): for API og MCP på sidene.
// - handle(request, { email, site }): Konto-siden /konto/ og API-et /api/konto/ på sidene, etter at siden har sjekket
//   JWT-en fra Access selv.
// Svarer ikke Konto, slipper sidene bare inn eieren (OWNER_EMAIL hos dem). Tilgang åpnes aldri for flere.
// Logger har aldri adresser, tokener eller innhold fra forespørselen. Bare hva som skjedde og status.

import { WorkerEntrypoint } from 'cloudflare:workers';
import { accessFor } from './access.js';
import { checkToken, cleanTokens } from './tokens.js';
import { handle } from './http.js';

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
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanTokens(env.ACCOUNT_DB, event.scheduledTime).catch((e) => fail('rydding', e)));
  },
};

// Avsenderen er den som har en service binding hit: bare Flylogg, Været og Status (README.md).
export class AccountApi extends WorkerEntrypoint {
  async access(email, site) {
    try { return { ok: true, ...(await accessFor(this.env, email, site)) }; } catch (e) { fail('tilgang', e); return { ok: false, allowed: false }; }
  }
  async checkToken(token, site, kind = 'api') {
    try { return { ok: true, ...(await checkToken(this.env, token, site, kind)) }; } catch (e) { fail('token', e); return { ok: false, allowed: false }; }
  }
  async handle(request, who) {
    try { return await handle(request, this.env, who); } catch (e) { fail('konto', e); return err500(); }
  }
}

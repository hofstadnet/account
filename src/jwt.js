// Konto sjekker selv hvem som er logget inn, i stedet for å tro på e-postadressen fra den som kaller.
//
// Alle Workers i samme Cloudflare-konto kan binde seg til Konto. Derfor holder det ikke at siden sier { email }: alt som
// endrer eller lager noe for en person (/api/konto/…, også tokener og Admin), krever at forespørselen har en gyldig JWT
// fra Access i hodet Cf-Access-Jwt-Assertion. Sidene sender forespørselen videre som den er, så hodet følger med.
//
// Signaturen sjekkes mot nøklene til teamet (ACCESS_TEAM_DOMAIN), og utsteder (iss), utløp (exp) og e-post sjekkes.
// Mottakeren (aud) må være en av appene i ACCESS_AUD (komma mellom): bare de Access-appene som står foran /api/konto/.
// Mangler lista, godtas ingen JWT, så en glemt liste stenger i stedet for å åpne for alle appene i teamet
// (beslutning 0006). Lokalt (DEV_USER) brukes ikke JWT.
//
// access() og checkToken() gir bare svar og endrer ingenting, så de tar fortsatt e-post og token.

const CERT_TTL_MS = 60 * 60 * 1000;
// En ukjent nøkkel-id gir høyst én ny henting i minuttet, så en falsk JWT ikke kan få Konto til å hente hele tiden
const CERT_RETRY_MS = 60 * 1000;
const FETCH_MS = 5000;
let certs = { at: 0, tried: 0, team: '', keys: new Map() };
/** Bare for testene. */
export const clearCerts = () => { certs = { at: 0, tried: 0, team: '', keys: new Map() }; };

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function keysFor(team, kid, fetcher, now) {
  const stale = certs.team !== team || now - certs.at > CERT_TTL_MS;
  const unknown = kid && !certs.keys.has(kid) && now - certs.tried > CERT_RETRY_MS;
  if (stale || unknown) {
    certs.tried = now;
    try {
      const r = await fetcher(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(FETCH_MS) });
      if (!r.ok) throw new Error('nøklene');
      const { keys } = await r.json();
      const map = new Map();
      for (const jwk of keys || []) {
        if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
        map.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
      }
      certs = { at: now, tried: now, team, keys: map };
    } catch (e) {
      // Nøklene vi har, gjelder fortsatt til de går ut. Har vi ingen, er det ingen innlogging.
      if (stale && certs.team !== team) throw e;
    }
  }
  return certs.keys;
}

/** Mottakerne Konto godtar (ACCESS_AUD), uten tomme. */
export const audsOf = (env) => String(env.ACCESS_AUD || '').split(',').map((x) => x.trim()).filter(Boolean);

/** E-postadressen i JWT-en fra Access (små bokstaver), eller null når den mangler eller er ugyldig. */
export async function jwtEmail(req, env, { fetcher = fetch, now = Date.now() } = {}) {
  const team = env.ACCESS_TEAM_DOMAIN;
  if (!team) return null;
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt || jwt.length > 8192) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try { header = decodeJson(parts[0]); payload = decodeJson(parts[1]); } catch { return null; }
  if (header?.alg !== 'RS256' || !header.kid) return null;
  let key;
  try { key = (await keysFor(team, header.kid, fetcher, now)).get(header.kid); } catch { return null; }
  if (!key) return null;
  let ok = false;
  try { ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1])); } catch { return null; }
  if (!ok) return null;
  const sec = Math.floor(now / 1000);
  if (payload.iss !== `https://${team}`) return null;
  const allowed = audsOf(env);
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!allowed.length || !auds.some((x) => allowed.includes(x))) return null;
  if (typeof payload.exp !== 'number' || payload.exp < sec) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > sec + 60) return null;
  return typeof payload.email === 'string' && payload.email.includes('@') ? payload.email.trim().toLowerCase() : null;
}

/**
 * Hvem forespørselen gjelder, sett fra Konto. who er det siden sendte ({ email, site }).
 * - /konto/… (bare filer): som før, uten e-post.
 * - /api/konto/…: e-posten fra JWT-en. Sender siden en annen adresse enn JWT-en har, gjelder ingen av dem.
 * - Bare lokalt (DEV_USER satt i .dev.vars, og forespørselen gjelder localhost): siden kan sende e-posten uten JWT.
 */
const isLocal = (req) => ['localhost', '127.0.0.1'].includes(new URL(req.url).hostname);

export async function verifiedWho(req, env, who, opts) {
  const site = who?.site;
  if (!new URL(req.url).pathname.startsWith('/api/konto/')) return { site };
  const email = await jwtEmail(req, env, opts);
  const claimed = typeof who?.email === 'string' ? who.email.trim().toLowerCase() : '';
  if (email) return claimed && claimed !== email ? { site } : { email, site };
  if (env.DEV_USER && claimed && isLocal(req)) return { email: claimed, site };
  return { site };
}

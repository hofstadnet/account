// Varsler: alle varslene fra delene på ett sted i Konto › Innstillinger (beslutning 0008).
//
// - Lista over kategoriene står her. Hver kategori hører til én del (site) og har en nøkkel i innstillingene til den
//   delen (prefs), som delen allerede leser i jobbene sine (prefsWith, beslutning 0005). Av og på er feltet «on» i
//   verdien. Resten av verdien (grensene i Været) tolkes ikke her og blir stående.
// - Kategorier som sender noe (e-post, nettleseren), er av til personen selv slår dem på: samtykket er at nøkkelen
//   finnes med on: true, og tiden er «at» i prefs. Kategorier som bare vises på siden, er på til de slås av.
// - Kanalene er det delen kan sende med. Varsler i nettleseren slås på per enhet i delen, fordi abonnementet hører til
//   service workeren der (Været › Flyvær). E-post går bare til eieren (bekreftede adresser hos Cloudflare).
// - Driftsvarslene til eieren (Status: jobber som feiler, utløp, fornying av tokens) settes i oppsettet (ALERT_TO), og
//   vises bare som informasjon.
// - Det som er aktuelt nå (påminnelsene), gir hver del selv i api/produkt/v1/varsler (hofstadnet/app docs/produkt.md).
//   Konto lagrer ingenting nytt.
// - En ny kategori legges inn her i samme omgang som delen kan sende eller vise den.

import { getPrefs, setPref } from './prefs.js';

export const CATEGORIES = [
  {
    id: 'favoritt', site: 'vaeret', key: 'fitAlert', default: false, sends: true,
    title: 'Når en favoritt kan passe',
    about: 'Kvelden før, mellom kl. 18 og 20, når en favorittstasjon ved et startsted kan passe i minst tre timer på rad i morgen. Etter værmodellene, ikke et klarsignal.',
    channels: [
      { id: 'push', label: 'Varsel i nettleseren', note: 'Slås på for hver enhet i Flyvær. På iPhone og iPad må Været ligge på Hjem-skjermen.' },
      { id: 'epost', label: 'E-post', owner: true, note: 'Bare til eieren.' },
    ],
    href: 'flyvaer', settings: 'Grenser for vind og kast, og denne enheten',
  },
  {
    id: 'utstyr', site: 'flylogg', key: 'equipAlert', default: true, sends: false,
    title: 'Utstyr som snart skal sjekkes',
    about: 'Sjekk av vingen og ompakking av reserven, etter dato og flytimer. Vises her og i Flylogg, sendes ikke.',
    channels: [{ id: 'liste', label: 'Vises i Varsler' }],
    href: '#/utstyr', settings: 'Utstyret og datoene',
  },
  {
    id: 'drift', site: 'status', key: null, owner: true, default: true, sends: true,
    title: 'Feil i driften',
    about: 'Jobber som stopper eller feiler, sider som slutter å melde seg, kvotene ved 70, 85 og 95 %, det som snart går ut, og fornying av tokens.',
    channels: [{ id: 'epost', label: 'E-post', owner: true, note: 'Til adressen i oppsettet. Endres der, ikke her.' }],
    href: '#/avansert', settings: 'Jobbene og utløpene i Avansert',
  },
];
export const byId = (id) => CATEGORIES.find((c) => c.id === id) || null;

/** Kategoriene personen ser: bare delene personen har, og eierens bare for eieren. */
export function visible(me) {
  const owner = !!me?.person?.owner;
  return CATEGORIES.filter((c) => me?.eff?.sites?.includes(c.site) && (!c.owner || owner));
}

const onOf = (c, pref) => (pref && pref.v && typeof pref.v === 'object' && typeof pref.v.on === 'boolean' ? pref.v.on : c.default);

/** Lista til Konto-siden: { ok, categories: [{ id, site, title, about, channels, on, at, fixed, href, settings }] }. */
export async function listFor(db, me) {
  const owner = !!me.person.owner;
  const cats = visible(me);
  const sites = [...new Set(cats.filter((c) => c.key).map((c) => c.site))];
  const prefs = Object.fromEntries(await Promise.all(sites.map(async (s) => [s, await getPrefs(db, me.person.id, s)])));
  return {
    ok: true,
    categories: cats.map((c) => {
      const pref = c.key ? prefs[c.site]?.[c.key] : null;
      return {
        id: c.id, site: c.site, title: c.title, about: c.about, href: c.href, settings: c.settings, sends: c.sends,
        channels: c.channels.filter((x) => !x.owner || owner).map(({ id, label, note }) => ({ id, label, ...(note ? { note } : {}) })),
        on: c.key ? onOf(c, pref) : c.default, at: pref?.at ?? null, fixed: !c.key,
      };
    }),
  };
}

/** Slår en kategori av eller på: { ok, on, at } eller { error, status }. Resten av verdien i delen blir stående. */
export async function setAlert(db, me, id, on, now = Date.now()) {
  const c = byId(id);
  if (!c || !visible(me).includes(c)) return { error: 'Fant ikke varselet', status: 404 };
  if (!c.key) return { error: 'Dette varselet settes i oppsettet', status: 400 };
  if (typeof on !== 'boolean') return { error: 'on må være true eller false', status: 400 };
  const cur = (await getPrefs(db, me.person.id, c.site))[c.key]?.v;
  const base = cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
  const r = await setPref(db, me.person.id, c.site, c.key, { ...base, on }, now);
  return r.error ? r : { ok: true, on, at: r.at };
}

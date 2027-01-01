// Konto-siden: /konto/ (Innstillinger: kontoen, visning, tokener og innstillingene i delene) og /konto/admin (Admin:
// brukere og tilgang, og snarveier til administrasjonen i delene). Alt på én side hver, uten undersider å klikke seg inn på.
// /konto/tokener viser Innstillinger ved tokenene. Lenken fra den samlede siden går dit på delens egen adresse, fordi
// Været sender /konto/ på egen adresse videre til app (bare /konto/admin og /konto/tokener blir der).
// Leveres av Konto-tjenesten gjennom siden du står på (Flylogg, Været eller Status), så adressen og innloggingen er
// sidens egen. Alt bygges med DOM-kall og textContent: CSP-en og Trusted Types stopper HTML fra tekst.
// Det du ikke har tilgang til, vises ikke. Nivå og sider hentes på nytt når fanen får fokus igjen.

import { levelBadge } from './shell/badges.js';
import { guardLogout } from './shell/v1/local.js';
import { collect } from './eksport.js';
import { nowItems, TONE_RANK, dueText } from './varsler.js';

// Under app.hofstad.net går lenkene til delene der, ellers til delenes egne adresser
const ON_APP = /^app\./.test(location.hostname);
const SITES = {
  flylogg: { name: 'Flylogg', url: ON_APP ? '/flylogg/' : 'https://flights.hofstad.net/' },
  vaeret: { name: 'Været', url: ON_APP ? '/vaeret/' : 'https://wx.hofstad.net/' },
  status: { name: 'Status', url: ON_APP ? '/status/' : 'https://status.hofstad.net/' },
  kunnskap: { name: 'Kunnskap', url: ON_APP ? '/kunnskap/' : 'https://app.hofstad.net/kunnskap/' },
};
const RIGHTS = {
  'history:all': 'All historikk', 'forecast:all': 'Varsel alle dager', thermal: 'Termikk', api: 'API-token',
  mcp: 'MCP', private: 'Private stasjoner', webcam: 'Webkamera', clubflights: 'Klubbturene i Flylogg', ask: 'Spør om turene i Flylogg (KI)',
};
const LEVELS = ['basic', 'premium', 'vip', 'admin'];
/** Rettighetene i lista over som personen ikke har (tom for Admin). */
const missingRights = (me) => (me.admin ? [] : Object.keys(RIGHTS).filter((r) => !(me.rights || []).includes(r)));

// Grunnstien: alt foran /konto/, så siden også virker under en sti på en samlet side senere
const at = location.pathname.indexOf('/konto');
const BASE = at > 0 ? location.pathname.slice(0, at) : '';
const api = (p) => `${BASE}/api/konto${p}`;

// Lys eller mørk fra det felles valget (hn_visning), ellers mørk
const vis = (document.cookie.match(/(?:^|;\s*)hn_visning=(light|dark|auto)/) || [])[1];
if (vis === 'light' || (vis === 'auto' && matchMedia('(prefers-color-scheme: light)').matches)) document.documentElement.dataset.theme = 'light';

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const $ = (id) => document.getElementById(id);
const fmt = (t) => (t ? new Date(t).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

async function call(path, method = 'GET', body) {
  const r = await fetch(api(path), {
    method, credentials: 'same-origin', redirect: 'manual',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await r.json(); } catch { /* tomt svar */ }
  // Access sender videre til innlogging (opaqueredirect, status 0): da er man ikke innlogget
  if (r.type === 'opaqueredirect') throw Object.assign(new Error('Ikke innlogget'), { status: 401 });
  if (!r.ok) throw Object.assign(new Error(data.error || `Feil ${r.status}`), { status: r.status });
  return data;
}

let me = null;

function view() {
  const p = location.pathname.slice(BASE.length).replace(/\/+$/, '');
  if (p === '/konto/admin' && me?.admin) return 'admin';
  return 'konto';
}
const hasTokens = () => me.rights.includes('api') || me.rights.includes('mcp');

// Menyen fra fellespakken: Konto sine valg øverst, så delens egne punkter når delen gir dem (api/produkt/v1/meny).
// Siden har ingen egen fanerad. Delen finnes fra verten (eller stien under app.hofstad.net).
const HOSTS = { flights: 'flylogg', wx: 'vaeret', status: 'status' };
const OWN = { flylogg: 'https://flights.hofstad.net', vaeret: 'https://wx.hofstad.net', status: 'https://status.hofstad.net' };
/** Delens egen adresse når siden står under app.hofstad.net, ellers null. Delen man står i først, ellers en man har. */
function ownSite() {
  if (!/^app\./.test(location.hostname)) return null;
  const part = currentPart();
  // Kunnskap har ingen egen adresse: da brukes en annen del personen har
  const site = me?.sites?.includes(part) && OWN[part] ? part : ['status', 'flylogg', 'vaeret'].find((s) => me?.sites?.includes(s));
  return site ? OWN[site] : null;
}
function currentPart() {
  if (/^app\./.test(location.hostname)) return BASE.replace(/^\//, '') || null;
  return HOSTS[location.hostname.split('.')[0]] || null;
}
// Delen toppfeltet og menyen viser: ingen under app.hofstad.net, der Konto hører til alle delene
const shellPart = () => (/^app\./.test(location.hostname) ? null : currentPart());
async function partItems() {
  if (!currentPart()) return [];
  try {
    const r = await fetch(`${BASE}/api/produkt/v1/meny`, { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' } });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d?.items) ? d.items : [];
  } catch { return []; }
}
async function shell() {
  // Innstillinger og Admin ligger i knappen med navnet nederst i menyen (fellespakken), ikke som egne punkter
  // Under app.hofstad.net er Konto felles for alle delene: ingen del er valgt, og menyen har ikke punktene til delen
  // siden tilfeldigvis står under (skallet sender /konto/ gjennom første del som svarer). På en dels egen adresse står
  // delens meny som før.
  const items = [];
  const own = shellPart() ? (await partItems()).filter((i) => !String(i?.href || '').startsWith('konto')) : [];
  try {
    const m = await import('./shell/v1/shell.js');
    // Menyen får svaret siden alt har hentet (render), så Konto ikke spørres om personen to ganger
    await m.mountShell({ part: shellPart(), root: `${BASE}/`, side: true, me: Promise.resolve({ me, known: true }), items: [...items, ...own.map((i) => ({ ...i, primary: false }))] });

  } catch { /* uten meny virker siden fortsatt */ }
}

// Logg ut: lokale data om brukeren fra alle delene ryddes først (shell/v1/local.js)
guardLogout(document);
// Logg ut i menyen: ta også bort merket for felles innlogging, som før
document.addEventListener('click', (e) => {
  if (e.target.closest?.('a[href="/cdn-cgi/access/logout"]')) document.cookie = 'hn_innlogget=; Max-Age=0; Path=/; Domain=hofstad.net; Secure; SameSite=Lax';
});

// Temaknappen i toppfeltet på mobil: siden har ikke theme.js, så fellespakken gjør byttet
document.addEventListener('click', async (e) => {
  if (!e.target.closest?.('[data-theme-toggle]')) return;
  const m = await import('./shell/v1/shell.js');
  m.setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});

// Adressen til en side i en del: under app.hofstad.net stien der, ellers delens egen adresse
const SEG = { flylogg: 'flylogg', vaeret: 'vaeret', status: 'status', kunnskap: 'kunnskap' };
const partUrl = (site, path) => (ON_APP ? `/${SEG[site]}/${path}` : `${OWN[site]}/${path}`);
// Innstillinger som hører til én del og lagres der (Konto har dem ikke): bare lenker
const PART_SETTINGS = [
  { site: 'flylogg', path: '#/innstillinger', label: 'Innstillinger', text: 'Profil, synlighet for nye turer, koblinger og turene som tabell' },
];
// Administrasjon i delene. Sidene finnes bare for eieren og bare på delenes egne adresser (beslutning 0002 i app).
// ?egen: Flyloggs forside sender ellers videre til den samlede siden, som bare viser «Åpne der» (src/redirect.js i flights).
const PART_ADMIN = [
  { site: 'flylogg', path: '?egen#/brukere', label: 'Brukere og klubber', text: 'Forespørsler om medlemskap, klubben til hver bruker og nye klubber' },
  { site: 'vaeret', path: 'stasjoner', label: 'Stasjoner og kilder', text: 'Stasjonene, kildene og oppsettet for hentingen' },
  // Drift for alle delene står ett sted. Det bare Flylogg og Været har (hver kilde, revisjonsloggen), lenkes fra kortet
  // til delen i Status › Avansert.
  { site: 'status', path: '#/avansert', label: 'Drift', text: 'Jobber, målinger, kostnad, avhengigheter og logg for alle delene, i Status › Avansert' },
  { site: 'status', path: '#/avansert/arkitektur', label: 'Arkitektur og datamodell', text: 'Tegning av hele løsningen, flytene, datamodellen og hver tjeneste' },
];
const THEMES = [['light', 'Lys'], ['auto', 'Som systemet'], ['dark', 'Mørk']];

function linkList(list, url) {
  return h('ul', { class: 'links' }, ...list.map((x) => h('li', {},
    h('a', { href: url(x) }, h('span', { class: 'part' }, SITES[x.site].name), ' ', h('strong', {}, x.label)),
    h('div', { class: 'note' }, x.text))));
}

function visning() {
  const cur = () => (document.cookie.match(/(?:^|;\s*)hn_visning=(light|dark|auto)/) || [])[1] || 'dark';
  const btns = THEMES.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur() === id), onclick: async () => {
    const m = await import('./shell/v1/shell.js');
    m.setTheme(id);
    for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.choice === cur()));
  } }, label));
  btns.forEach((b, i) => { b.dataset.choice = THEMES[i][0]; });
  return h('section', { class: 'card' }, h('h2', {}, 'Visning'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Lys eller mørk visning' }, ...btns),
    h('p', { class: 'note' }, 'Gjelder alle sidene på hofstad.net.'));
}

async function konto() {
  const mine = PART_SETTINGS.filter((x) => me.sites.includes(x.site));
  const out = [
    h('h1', {}, 'Innstillinger'),
    h('div', { class: 'grid' },
      h('section', { class: 'card' }, h('h2', {}, me.name || 'Uten navn'), h('p', {}, 'Nivå: ', levelBadge(me.level.id, me.level.name, true)),
        h('p', { class: 'note' }, `${me.hint} · innlogget med Google`),
        h('p', {}, h('a', { class: 'hn-btn', href: '/cdn-cgi/access/logout' }, 'Logg ut'), ' ', h('a', { href: 'https://app.hofstad.net/personvern/' }, 'Personvern'))),
      h('section', { class: 'card' }, h('h2', {}, 'Sidene dine'),
        h('ul', {}, ...Object.entries(SITES).filter(([id]) => me.sites.includes(id)).map(([, s]) => h('li', {}, h('a', { href: s.url }, s.name)))),
        me.rights.length ? h('p', { class: 'note' }, 'Med nivået ditt: ', me.rights.map((r) => RIGHTS[r] || r).join(', ')) : null,
        // Det nivået ikke har, så en ny pilot skjønner hvorfor historikken stopper eller termikken mangler
        missingRights(me).length ? h('p', { class: 'note' }, 'Ikke med i nivået: ', missingRights(me).map((r) => RIGHTS[r]).join(', ')) : null,
        h('p', { class: 'note' }, 'Tilgang og nivå gis av administratoren.')),
      visning()),
  ];
  out.push(await varsler());
  if (mine.length) out.push(h('section', { class: 'card' }, h('h2', {}, 'I delene'), linkList(mine, (x) => partUrl(x.site, x.path))));
  out.push(lastNed());
  if (hasTokens()) {
    const own = ownSite();
    out.push(h('section', { id: 'tokener', class: 'tok' }, h('h2', {}, 'Tokener til API og MCP'),
      ...(own ? [h('div', { class: 'card' }, h('p', {}, 'Tokener lages og slettes på delens egen adresse, ikke på den samlede siden.'),
        h('p', {}, h('a', { class: 'hn-btn primary', href: `${own}/konto/tokener` }, 'Åpne tokenene')))] : await tokener())));
  }
  if (me.admin) out.push(h('section', { class: 'card' }, h('h2', {}, 'Admin'), h('p', {}, h('a', { class: 'hn-btn', href: `${BASE}/konto/admin` }, 'Brukere, tilgang og administrasjon i delene'))));
  return out;
}

// Varsler: alle varslene fra delene på ett sted (src/alerts.js, beslutning 0008). Av og på lagres i delens innstillinger
// i Konto, så jobbene i delene ser valget. Det som er aktuelt nå, og enhetene som får varsler i nettleseren, gir hver del
// selv (api/produkt/v1/varsler). Bare delene på samme opprinnelse spørres: alle under app.hofstad.net, ellers delen man
// står i. En del som ikke svarer innen 1,5 s, hoppes over.
// Status gir alarmene i driften (kategorien «drift», bare eieren).
const ALERT_PARTS = ['flylogg', 'vaeret', 'status'];
async function partAlerts(sites) {
  const want = ALERT_PARTS.filter((s) => sites.includes(s) && (ON_APP || s === currentPart()));
  const one = async (site) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    try {
      const r = await fetch(ON_APP ? `/${SEG[site]}/api/produkt/v1/varsler` : `${BASE}/api/produkt/v1/varsler`,
        { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' }, signal: ctl.signal });
      if (!r.ok) return null;
      const d = await r.json();
      return d?.v === 1 ? { site, items: Array.isArray(d.items) ? d.items.slice(0, 20) : [], devices: Number.isInteger(d.devices) ? d.devices : null } : null;
    } catch { return null; } finally { clearTimeout(t); }
  };
  return (await Promise.all(want.map(one))).filter(Boolean);
}
async function varsler() {
  const box = h('section', { class: 'card', id: 'varsler' }, h('h2', {}, 'Varsler'), h('p', { class: 'note' }, 'Henter …'));
  let d;
  try { d = await call('/varsler'); } catch { box.replaceChildren(h('h2', {}, 'Varsler'), h('p', { class: 'note' }, 'Kan ikke hente varslene akkurat nå.')); return box; }
  if (!d.categories?.length) { box.remove(); return box; }
  const answers = await partAlerts(me.sites);
  const devicesOf = (site) => answers.find((a) => a.site === site)?.devices ?? null;
  const nowList = h('div');
  const drawNow = () => {
    const on = new Set(d.categories.filter((c) => c.on).map((c) => `${c.site}:${c.id}`));
    const rows = nowItems(answers, on);
    nowList.replaceChildren(...(rows.length ? [h('ul', { class: 'alerts-now' }, ...rows.map((r) => h('li', { class: `tone-${TONE_RANK[r.tone] !== undefined ? r.tone : 'calm'}` },
      h('a', { href: r.href ? partUrl(r.site, r.href) : SITES[r.site].url }, h('span', { class: 'part' }, SITES[r.site].name), ' ', h('strong', {}, r.title)),
      h('div', { class: 'note' }, [dueText(r.due), r.note].filter(Boolean).join(' · ')))))] : []));
  };
  const msg = h('p', { class: 'note', 'aria-live': 'polite' });
  const rows = d.categories.map((c) => {
    const id = `alert-${c.id}`;
    const box2 = h('input', { type: 'checkbox', id, role: 'switch', checked: !!c.on, disabled: !!c.fixed });
    const when = h('span', { class: 'note' });
    const showWhen = () => { when.textContent = c.fixed ? 'Alltid på' : c.at ? `${c.on ? 'Slått på' : 'Slått av'} ${fmt(c.at)}` : c.on ? 'På' : 'Av'; };
    showWhen();
    box2.addEventListener('change', async () => {
      box2.disabled = true;
      try {
        const r = await call(`/varsler/${c.id}`, 'PUT', { on: box2.checked });
        c.on = r.on; c.at = r.at;
        msg.textContent = `${c.title}: ${c.on ? 'på' : 'av'}.${c.on && c.channels.some((x) => x.id === 'push') ? ' Varsler i nettleseren må også slås på på hver enhet.' : ''}`;
      } catch (err) { box2.checked = !!c.on; msg.textContent = err.message; }
      box2.disabled = false; showWhen(); drawNow();
    });
    const dev = devicesOf(c.site);
    const chan = c.channels.map((x) => {
      let note = x.note || '';
      if (x.id === 'push' && dev !== null) note = `${dev === 0 ? 'Ingen enheter ennå.' : dev === 1 ? '1 enhet får varsler.' : `${dev} enheter får varsler.`} ${note}`.trim();
      return h('li', {}, h('strong', {}, x.label), note ? ` – ${note}` : '');
    });
    return h('li', { class: 'alert' },
      h('div', { class: 'alert-head' }, h('label', { class: 'check', for: id }, box2, h('span', {}, h('span', { class: 'part' }, SITES[c.site].name), ' ', h('strong', {}, c.title))), when),
      h('p', { class: 'note' }, c.about),
      h('ul', { class: 'note chan' }, ...chan),
      c.href && c.settings ? h('p', { class: 'note' }, h('a', { href: partUrl(c.site, c.href) }, `${c.settings} i ${SITES[c.site].name}`)) : null);
  });
  drawNow();
  box.replaceChildren(h('h2', {}, 'Varsler'), nowList, h('ul', { class: 'alerts' }, ...rows), msg,
    h('p', { class: 'note' }, 'Varsler som sender noe, er av til du slår dem på, og kan slås av her når som helst. Valget følger deg til alle enhetene.'));
  return box;
}

// «Last ned alt ditt»: kontoen og dataene i delene i én ZIP (public/eksport.js)
function lastNed() {
  const st = h('p', { class: 'note', 'aria-live': 'polite' });
  const btn = h('button', { type: 'button', class: 'hn-btn primary', id: 'lastned', onclick: async () => {
    btn.disabled = true;
    try {
      const where = { base: BASE, onApp: ON_APP, part: currentPart(), origin: location.origin };
      const r = await collect(me, where, { onProgress: (t) => { st.textContent = t; } });
      const a = h('a', { href: URL.createObjectURL(r.blob), download: r.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      const size = r.blob.size < 1048576 ? `${Math.max(1, Math.round(r.blob.size / 1024))} kB` : `${(r.blob.size / 1048576).toLocaleString('nb-NO', { maximumFractionDigits: 1 })} MB`;
      st.textContent = `Lastet ned ${r.name} (${size}, ${r.summary.files} filer).` + (r.summary.missing.length ? ' Noe kom ikke med: se LESMEG.txt i arkivet, og prøv igjen.' : '');
    } catch (err) { st.textContent = `Kunne ikke laste ned: ${err.message}`; }
    btn.disabled = false;
  } }, 'Last ned alt ditt (ZIP)');
  const here = ON_APP ? 'fra alle sidene dine' : `fra Konto og ${SITES[currentPart()]?.name || 'denne siden'}`;
  return h('section', { class: 'card', id: 'alt-ditt' }, h('h2', {}, 'Last ned alt ditt'),
    h('p', { class: 'note' }, `Alt om deg ${here} i én fil: kontoen og valgene dine, turene som JSON og CSV, sporene som IGC, GPX eller KML, utstyret og profilen. Bare dine egne data, aldri andres turer, og aldri tokener.`),
    ON_APP ? null : h('p', { class: 'note' }, 'På app.hofstad.net/konto/ kommer alle sidene med i samme fil.'),
    h('p', {}, btn), st);
}

async function tokener() {
  const box = h('div', {}, h('p', { class: 'note' }, 'Henter …'));
  const shown = h('div');
  const load = async () => {
    const d = await call('/tokens');
    const name = h('input', { id: 'tname', maxLength: 60, required: true, autocomplete: 'off' });
    const days = h('select', { id: 'tdays' }, ...d.days.map((n) => h('option', { value: String(n), selected: n === 90 }, `${n} dager`)));
    const checks = me.sites.map((id) => h('input', { type: 'checkbox', value: id, checked: me.sites.length === 1 }));
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const sites = checks.filter((c) => c.checked).map((c) => c.value);
        try {
          const r = await call('/tokens', 'POST', { name: name.value, sites, days: Number(days.value) });
          shown.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Tokenet ditt'),
            h('p', {}, 'Kopier det nå. Det vises bare denne ene gangen.'), h('div', { class: 'secret' }, r.token),
            h('button', { type: 'button', onclick: (ev) => navigator.clipboard?.writeText(r.token).then(() => { ev.target.textContent = 'Kopiert'; }) }, 'Kopier')));
          await load();
        } catch (err) { shown.replaceChildren(h('p', { class: 'err' }, err.message)); }
      },
    },
    h('label', { for: 'tname' }, 'Navn', name),
    ...checks.map((c, i) => h('label', { class: 'check' }, c, SITES[me.sites[i]].name)),
    h('label', { for: 'tdays' }, 'Utløper', days),
    h('button', { class: 'go' }, 'Lag token'));
    box.replaceChildren(
      h('div', { class: 'card' }, h('h2', {}, 'Nytt token'), form,
        h('p', { class: 'note' }, `Ett token kan gjelde flere sider, men varer da høyst ${d.multiMaxDays} dager.`)),
      h('div', { class: 'card scroll' }, h('h2', {}, 'Tokenene dine'), d.tokens.length ? h('table', {},
        h('tr', {}, ...['Navn', 'Gjelder', 'Laget', 'Utløper', 'Sist brukt', ''].map((t) => h('th', {}, t))),
        ...d.tokens.map((t) => h('tr', {},
          h('td', {}, t.name), h('td', {}, t.sites.map((s) => SITES[s]?.name || s).join(', ')),
          h('td', {}, fmt(t.created_at)), h('td', { class: t.expired ? 'err' : null }, t.expired ? 'Utløpt' : fmt(t.expires_at)),
          h('td', {}, fmt(t.last_used)),
          h('td', {}, h('button', { class: 'del', onclick: async (ev) => {
            // Som «Fjern» på personer: først «Bekreft», så slettes tokenet. Det kan ikke angres, og det som bruker det,
            // slutter å virke. Går tilbake etter fem sekunder.
            const b = ev.currentTarget;
            if (b.dataset.armed !== '1') {
              b.dataset.armed = '1'; b.textContent = `Bekreft: slett ${t.name}`;
              setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Slett'; }, 5000);
              return;
            }
            await call(`/tokens/${t.id}`, 'DELETE'); await load();
          } }, 'Slett'))))) : h('p', { class: 'note' }, 'Ingen tokener ennå.')));
  };
  await load();
  return [shown, box];
}

// Unntak for én person: en rettighet gitt eller tatt bort, f.eks. én privat stasjon (station:10042)
function grantsEditor(p, msg, load) {
  let list = (p.grants || []).filter((g) => g && g.right).map((g) => ({ right: g.right, allow: !!g.allow }));
  const body = h('div', { class: 'grants' });
  const save = async () => {
    try { await call(`/admin/people/${p.id}`, 'PATCH', { grants: list }); msg.textContent = `Lagret unntakene for ${p.name}.`; await load(); } catch (e) { msg.textContent = e.message; }
  };
  const draw = () => {
    const right = h('input', { list: 'rights-list', placeholder: 'station:10042', maxLength: 30, 'aria-label': `Rettighet for ${p.name}` });
    const allow = h('select', { 'aria-label': 'Gi eller ta bort' }, h('option', { value: '1' }, 'Gi'), h('option', { value: '0' }, 'Ta bort'));
    body.replaceChildren(
      list.length ? h('ul', {}, ...list.map((g, i) => h('li', {}, `${g.allow ? 'Gitt' : 'Tatt bort'}: ${RIGHTS[g.right] || g.right} `,
        h('button', { type: 'button', class: 'del', onclick: () => { list = list.filter((_, j) => j !== i); save(); } }, 'Fjern')))) : h('p', { class: 'note' }, 'Ingen unntak.'),
      h('form', { onsubmit: (e) => { e.preventDefault(); const r = right.value.trim(); if (!r) return; list = [...list.filter((g) => g.right !== r), { right: r, allow: allow.value === '1' }]; save(); } },
        right, allow, h('button', { class: 'go' }, 'Legg til')));
  };
  draw();
  return h('details', { class: 'grants-d' }, h('summary', {}, `Unntak (${list.length})`), body);
}

// «Meld fra» (fellespakken report.js): meldingene fra alle delene, nyeste først. Skjermbildet åpnes stort ved trykk.
const KIND = { feil: 'Feil', forslag: 'Forslag', annet: 'Annet' };
const STATUS = { ny: 'Ny', sett: 'Sett', 'løst': 'Løst' };
const PART_NAME = { flylogg: 'Flylogg', vaeret: 'Været', status: 'Status', kunnskap: 'Kunnskap', app: 'I dag', konto: 'Konto' };
const ourHost = (u) => { try { const x = new URL(u); return /(^|\.)hofstad\.net$/.test(x.hostname) || x.hostname === 'localhost' || x.hostname.endsWith('.localhost') ? x : null; } catch { return null; } };
const when = (t) => new Date(t).toLocaleString('nb-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function meldinger() {
  let filter = 'ny';
  const list = h('div', { class: 'reports' }, h('p', { class: 'note' }, 'Henter …'));
  const msg = h('p', { role: 'status', class: 'note' });
  const seg = h('div', { class: 'seg reports-filter', role: 'group', 'aria-label': 'Vis meldinger' });
  const load = async () => {
    const d = await call(`/admin/meldinger${filter ? `?status=${encodeURIComponent(filter)}` : ''}`);
    seg.replaceChildren(...[['ny', 'Nye'], ['sett', 'Sett'], ['løst', 'Løst'], ['', 'Alle']].map(([id, label]) => {
      const n = id ? d.counts[id] : Object.values(d.counts).reduce((a, b) => a + b, 0);
      return h('button', { type: 'button', 'aria-pressed': String(id === filter), onclick: () => { filter = id; load().catch((e) => { msg.textContent = e.message; }); } }, `${label} (${n})`);
    }));
    if (!d.reports.length) { list.replaceChildren(h('p', { class: 'hn-empty' }, filter === 'ny' ? 'Ingen nye meldinger.' : 'Ingen meldinger her.')); return; }
    list.replaceChildren(...d.reports.map((r) => {
      const u = ourHost(r.url);
      const where = u ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, `${u.host}${u.pathname}${u.hash}`) : (r.url || 'ukjent side');
      const set = (status) => async () => { try { await call(`/admin/meldinger/${r.id}`, 'PATCH', { status }); await load(); } catch (e) { msg.textContent = e.message; } };
      const del = h('button', { type: 'button', class: 'del', onclick: async (ev) => {
        const b = ev.currentTarget;
        if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Bekreft: slett'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Slett'; }, 5000); return; }
        try { await call(`/admin/meldinger/${r.id}`, 'DELETE'); msg.textContent = 'Meldingen er slettet.'; await load(); } catch (e) { msg.textContent = e.message; }
      } }, 'Slett');
      const img = r.image ? h('a', { class: 'report-shot', href: api(`/admin/meldinger/${r.id}/bilde`), target: '_blank', rel: 'noopener', 'aria-label': 'Åpne skjermbildet' },
        h('img', { src: api(`/admin/meldinger/${r.id}/bilde`), alt: 'Skjermbilde fra meldingen', loading: 'lazy' })) : null;
      return h('article', { class: `report report-${r.status === 'løst' ? 'done' : r.status}` },
        h('div', { class: 'report-head' },
          h('span', { class: `report-kind kind-${r.kind}` }, KIND[r.kind] || r.kind),
          h('strong', {}, r.person.name), r.person.level ? levelBadge(r.person.level, { basic: 'Basic', premium: 'Premium', vip: 'VIP', admin: 'Admin' }[r.person.level]) : null,
          h('span', { class: 'note' }, `${when(r.at)} · ${PART_NAME[r.part] || PART_NAME[r.site] || r.site}`)),
        h('p', { class: 'report-text' }, r.text),
        img,
        h('p', { class: 'note report-meta' }, where, ` · ${r.view || '?'}${r.theme ? `, ${r.theme === 'light' ? 'lys' : 'mørk'}` : ''} · ${r.browser || 'ukjent nettleser'}`),
        h('div', { class: 'report-acts' },
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Status' }, ...Object.entries(STATUS).map(([id, label]) =>
            h('button', { type: 'button', 'aria-pressed': String(r.status === id), onclick: set(id) }, label))),
          del));
    }));
  };
  const card = h('section', { class: 'card', id: 'meldinger' }, h('h2', {}, 'Meldinger'),
    h('p', { class: 'note' }, 'Fra «Meld fra» nederst i menyen på alle sidene. Skjermbildene slettes etter 90 dager, meldingene etter ett år.'),
    seg, msg, list);
  load().catch((e) => { list.replaceChildren(h('p', { class: 'err' }, e.message)); });
  return card;
}

async function admin() {
  const box = h('div', {}, h('p', { class: 'note' }, 'Henter …'));
  const msg = h('p', { role: 'status' });
  const load = async () => {
    const d = await call('/admin/people');
    const levelName = Object.fromEntries(d.levels.map((l) => [l.id, l.name]));
    const row = (p) => {
      const owner = p.origin === 'eier';
      const lvl = h('select', { disabled: owner, 'aria-label': `Nivå for ${p.name}` }, ...LEVELS.map((id) => h('option', { value: id, selected: p.level === id }, levelName[id] || id)));
      const checks = d.sites.map((s) => h('input', { type: 'checkbox', checked: owner || p.sites.includes(s), disabled: owner, 'aria-label': `${SITES[s].name} for ${p.name}` }));
      const save = async () => {
        try { await call(`/admin/people/${p.id}`, 'PATCH', { level: lvl.value, sites: d.sites.filter((_, i) => checks[i].checked) }); msg.textContent = `Lagret ${p.name}.`; await load(); } catch (e) { msg.textContent = e.message; }
      };
      lvl.addEventListener('change', save);
      for (const c of checks) c.addEventListener('change', save);
      return h('tr', {},
        h('td', {}, h('strong', {}, p.name), h('div', { class: 'note' }, owner ? `${p.hint} · eier` : p.hint), owner ? null : grantsEditor(p, msg, load)),
        h('td', {}, levelBadge(p.level, levelName[p.level]), ' ', lvl),
        ...checks.map((c) => h('td', {}, c)),
        h('td', { class: 'note' }, p.last_seen ? fmt(p.last_seen) : 'Ikke innlogget'),
        h('td', {}, owner ? '' : h('button', { class: 'del', onclick: async (ev) => {
          // To trykk: først «Bekreft», så fjernes personen. Går tilbake etter fem sekunder.
          const b = ev.currentTarget;
          if (b.dataset.armed !== '1') {
            b.dataset.armed = '1'; b.textContent = `Bekreft: fjern ${p.name}`;
            setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Fjern'; }, 5000);
            return;
          }
          try { await call(`/admin/people/${p.id}`, 'DELETE'); msg.textContent = `Fjernet ${p.name}.`; await load(); } catch (e) { msg.textContent = e.message; }
        } }, 'Fjern')));
    };
    const email = h('input', { id: 'pemail', type: 'email', required: true, autocomplete: 'off' });
    const pname = h('input', { id: 'pname', maxLength: 80, autocomplete: 'off' });
    const plevel = h('select', { id: 'plevel' }, ...LEVELS.filter((id) => id !== 'admin' || me.owner).map((id) => h('option', { value: id }, levelName[id] || id)));
    const pchecks = d.sites.map((s) => h('input', { type: 'checkbox', value: s, checked: s !== 'status' }));
    const add = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await call('/admin/people', 'POST', { email: email.value, name: pname.value, level: plevel.value, sites: pchecks.filter((c) => c.checked).map((c) => c.value) });
          msg.textContent = 'Lagt til. Personen kan logge inn med en gang.'; await load();
        } catch (err) { msg.textContent = err.message; }
      },
    },
    h('label', { for: 'pemail' }, 'E-post (Google-kontoen)', email), h('label', { for: 'pname' }, 'Navn', pname),
    h('label', { for: 'plevel' }, 'Nivå', plevel), ...pchecks.map((c) => h('label', { class: 'check' }, c, SITES[c.value].name)),
    h('button', { class: 'go' }, 'Gi tilgang'));
    box.replaceChildren(
      h('datalist', { id: 'rights-list' }, ...Object.keys(RIGHTS).map((r) => h('option', { value: r }, RIGHTS[r])), h('option', { value: 'station:' }, 'Én stasjon (nummeret)')),
      h('div', { class: 'card' }, h('h2', {}, 'Gi tilgang'), add, h('p', { class: 'note' }, 'Adressen lagres ikke, bare en kode av den og en forkortet adresse du kjenner igjen.')),
      h('div', { class: 'card scroll' }, h('h2', {}, 'Brukere'), h('table', {},
        h('tr', {}, ...['Person', 'Nivå', ...d.sites.map((s) => (s === 'status' ? 'Status Avansert' : SITES[s].name)), 'Sist innlogget', ''].map((t) => h('th', {}, t))),
        ...d.people.map(row))),
      h('div', { class: 'card' }, h('h2', {}, 'Nivåene'), h('div', { class: 'badges' }, ...d.levels.map((l) => levelBadge(l.id, l.name, true))),
        h('ul', {}, ...d.levels.filter((l) => l.id !== 'admin').map((l) => h('li', {}, `${l.name}: `, l.rights.length ? l.rights.map((r) => RIGHTS[r] || r).join(', ') : 'det åpne')))));
  };
  await load();
  const parts = me.owner ? PART_ADMIN.filter((x) => me.sites.includes(x.site)) : [];
  return [h('h1', {}, 'Admin'), msg,
    parts.length ? h('section', { class: 'card' }, h('h2', {}, 'I delene'), linkList(parts, (x) => `${OWN[x.site]}/${x.path}`),
      h('p', { class: 'note' }, 'Åpnes på delens egen adresse.')) : null,
    meldinger(), box].filter(Boolean);
}

async function render() {
  // Fellespakken (shell.js med icons.js) hentes mens Konto svarer, ikke etter
  import('./shell/v1/shell.js').catch(() => {});
  try {
    me = await call('/me');
  } catch (e) {
    // Uten innlogging eller tilgang: menyen likevel, og en vei videre
    try { const m = await import('./shell/v1/shell.js'); await m.mountShell({ part: shellPart(), root: `${BASE}/`, items: [] }); } catch { /* uten meny */ }
    const out = e.status === 401;
    // Konto svarer ikke (feil, for mange kall, ingen nett): innloggingen er ukjent, så siden sier det med samme tekst og
    // «Prøv igjen» som på I dag og i Været (docs/like-funksjoner.md), i stedet for «Ingen tilgang» og å logge ut
    if (!out && e.status !== 403) {
      const again = h('button', { class: 'hn-btn primary', type: 'button' }, 'Prøv igjen');
      again.addEventListener('click', () => location.reload());
      $('main').replaceChildren(h('h1', {}, 'Får ikke sjekket innloggingen akkurat nå'),
        h('p', {}, 'Kontoen svarer ikke. Prøv igjen om litt.'), h('p', {}, again, ' ', h('a', { class: 'hn-btn', href: `${BASE}/` }, 'Til forsiden')));
      return;
    }
    $('main').replaceChildren(
      h('h1', {}, out ? 'Logg inn' : 'Ingen tilgang'),
      h('p', {}, out ? 'Konto viser nivået ditt, sidene du har og tokenene dine. Logg inn med Google for å se den.'
        : 'Kontoen din har ikke tilgang her. Be administratoren om tilgang, eller logg inn med en annen konto.'),
      h('p', {}, out ? h('a', { class: 'hn-btn primary', href: `${BASE}/api/login` }, 'Logg inn med Google')
        : h('a', { class: 'hn-btn', href: '/cdn-cgi/access/logout' }, 'Logg ut og bruk en annen konto'), ' ',
      h('a', { class: 'hn-btn', href: `${BASE}/` }, 'Til forsiden')));
    return;
  }
  const v = view();
  // Admin og tokener brukes bare på delenes egne adresser: den samlede siden slipper ikke gjennom
  // /api/konto/admin og /api/konto/tokens (beslutning 0002 i hofstadnet/app). Admin sendes videre dit, og
  // Innstillinger viser en lenke dit i stedet for tokenene.
  const own = v === 'admin' ? ownSite() : null;
  if (own) { location.replace(`${own}/konto/admin`); return; }
  const oldTokens = /\/konto\/tokener\/?$/.test(location.pathname);
  // Menyen og innholdet hentes samtidig: menyen spør delene, innholdet spør Konto og delene (varsler)
  const menu = shell();
  try {
    const content = v === 'admin' ? await admin() : await konto();
    await menu;
    $('main').replaceChildren(...content);
    if (oldTokens || location.hash === '#tokener') $('tokener')?.scrollIntoView();
  } catch (e) {
    $('main').replaceChildren(h('p', { class: 'err' }, e.message));
  }
}

// Nytt nivå eller nye sider vises uten ny innlogging: hent på nytt når fanen blir synlig igjen
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (Date.now() - hiddenAt > 30e3) render();
});
render();

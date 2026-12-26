// Nivåmerket i toppfeltet på Flylogg, Været og Status. Sidene laster det fra seg selv (konto/shell/chip.js, sendt hit
// over bindingen), så det er samme kode på alle sidene og ingen kopier å holde like.
//
// Bruk på siden: et tomt element med data-hn-konto (gjerne hidden) i toppfeltet, og
//   <link rel="stylesheet" href="konto/shell/badges.css"> og <script type="module" src="konto/shell/chip.js"></script>
// Merket vises bare når /api/konto/me svarer (innlogget med tilgang), og lenker til Konto. Ellers forblir elementet
// skjult, så siden ser ut som før. Hendelsen «hn-innlogget» på document henter det på nytt (etter innlogging uten ny side).
// Adressene regnes fra der skriptet ligger, så det virker også under en sti. Ingen HTML fra tekst (Trusted Types).

import { levelBadge } from './badges.js';

const base = new URL('../../', import.meta.url);

async function load() {
  const slots = [...document.querySelectorAll('[data-hn-konto]')];
  if (!slots.length) return;
  let me = null;
  try {
    const r = await fetch(new URL('api/konto/me', base), { credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'application/json' } });
    if (r.ok) me = await r.json();
  } catch { /* uten nett eller Konto: ingen merke */ }
  for (const el of slots) {
    if (!me?.ok || !me.level) { el.replaceChildren(); el.hidden = true; continue; }
    const a = document.createElement('a');
    a.className = 'hn-konto';
    a.href = new URL('konto/', base).pathname;
    a.title = `Konto: ${me.name || ''} (${me.level.name})`.replace(' ()', '');
    a.append(levelBadge(me.level.id, me.level.name));
    el.replaceChildren(a);
    el.hidden = false;
  }
}

document.addEventListener('hn-innlogget', load);
load();

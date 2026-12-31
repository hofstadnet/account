// Felles utlogging: lokale data om brukeren ryddes før Access logger ut, uansett hvilken side man logger ut fra.
//
// Hver del melder selv fra om hvilke lagre i nettleseren den eier, i localStorage under «hn.lokalt.<del>» (JSON
// { ls: [nøkler], caches: [navn], idb: [navn] }). Flylogg gjør det i public/js/store.js. Delene på samme opphav (app,
// konto) rydder alt som er meldt fra om, så en tidligere pilots turer ikke blir liggende på en delt PC. Tema og andre
// valg som ikke er om personen, meldes ikke og blir stående.

export const PREFIX = 'hn.lokalt.';
const LOGOUT = '/cdn-cgi/access/logout';

function registered(ls) {
  const out = { ls: new Set(), caches: new Set(), idb: new Set(), keys: [] };
  try {
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || !k.startsWith(PREFIX)) continue;
      out.keys.push(k);
      let v = null;
      try { v = JSON.parse(ls.getItem(k)); } catch { /* ugyldig: bare nøkkelen ryddes */ }
      for (const t of ['ls', 'caches', 'idb']) for (const n of Array.isArray(v?.[t]) ? v[t] : []) if (typeof n === 'string' && n) out[t].add(n);
    }
  } catch { /* lagring av */ }
  return out;
}

/** Sletter alt delene har meldt fra om. Gir seg etter `ms` millisekunder, så utloggingen aldri henger. */
export async function clearLocalData(env = globalThis, ms = 1500) {
  const ls = env.localStorage, r = registered(ls);
  try { for (const k of [...r.ls, ...r.keys]) ls.removeItem(k); } catch { /* lagring av */ }
  // Menyens minne av personen i fanen (shell.js)
  try { for (const k of ['hn.me', 'hn.del', 'hn.menyer']) env.sessionStorage?.removeItem(k); } catch { /* lagring av */ }
  const jobs = [
    ...[...r.caches].map((n) => Promise.resolve(env.caches?.delete(n)).catch(() => {})),
    ...[...r.idb].map((n) => new Promise((ok) => {
      try { const q = env.indexedDB.deleteDatabase(n); q.onsuccess = q.onerror = q.onblocked = () => ok(); } catch { ok(); }
    })),
  ];
  await Promise.race([Promise.all(jobs), new Promise((ok) => setTimeout(ok, ms))]);
  return { ls: r.ls.size, caches: r.caches.size, idb: r.idb.size };
}

/**
 * Spør delene om man kan gå. En del med noe som ikke er lagret, legger en funksjon i `hnLeaveChecks` (globalt) som
 * spør personen og gir `false` når hen vil bli. Da slettes ingenting. Ellers kan funksjonen gjøre klart for utloggingen.
 */
export function mayLogout(env = globalThis) {
  for (const f of Array.isArray(env.hnLeaveChecks) ? env.hnLeaveChecks : []) {
    try { if (f() === false) return false; } catch { /* en feil i en del stopper ikke utloggingen */ }
  }
  return true;
}

/** Fanger klikk på «Logg ut» (alle lenker til Access sin utlogging), spør delene, rydder og går så videre. Én gang per dokument. */
export function guardLogout(doc = globalThis.document, env = globalThis) {
  if (!doc || doc.__hnLogout) return;
  doc.__hnLogout = true;
  doc.addEventListener('click', (e) => {
    const a = e.target instanceof env.Element ? e.target.closest('a[href]') : null;
    if (!a || new URL(a.getAttribute('href'), env.location.href).pathname !== LOGOUT) return;
    e.preventDefault();
    // Utloggingen er håndtert her: delenes egne lyttere på samme klikk skal ikke spørre eller rydde en gang til
    e.stopImmediatePropagation?.();
    if (!mayLogout(env)) return;
    clearLocalData(env).finally(() => { env.location.href = a.href; });
  }, true);
}

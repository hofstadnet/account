// Varsler på Konto › Innstillinger: det som er aktuelt nå fra delene (api/produkt/v1/varsler), for kategoriene som er
// på (src/alerts.js). Uten DOM, så det kan testes.

export const TONE_RANK = { bad: 0, warn: 1, ok: 2, calm: 3 };
export const dueText = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? new Date(`${d}T12:00:00`).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/** Lista over det som er aktuelt nå, fra delene, for kategoriene som er på. */
export function nowItems(answers, on) {
  const rows = [];
  for (const a of answers) for (const it of a.items) {
    if (!it || typeof it.title !== 'string' || !on.has(`${a.site}:${it.category}`)) continue;
    rows.push({ ...it, site: a.site });
  }
  return rows.sort((x, y) => (TONE_RANK[x.tone] ?? 9) - (TONE_RANK[y.tone] ?? 9) || String(x.due || '9').localeCompare(String(y.due || '9')));
}


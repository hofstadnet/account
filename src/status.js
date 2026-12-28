// Sammendraget til den felles statussiden (hofstadnet-status/1), sendt over service binding STATUS (Workeren
// hofstadnet-status, StatusIngest.report) hver time. Uten bindingen sendes ingenting.
// Bare tilstander og tall: aldri personer, adresser, tokener eller feiltekst.
import { getState, latestBackup } from './backup.js';

const HOUR = 3600000;
const JOB_LATE = 26 * HOUR; // jobbene går én gang i døgnet (kl. 03:17 UTC)

const jobState = (s, now) => (!s ? 'never' : s.ok === false ? 'failed' : now - s.at > JOB_LATE ? 'late' : 'ok');

export async function snapshot(env, now = Date.now()) {
  const db = env.ACCOUNT_DB;
  const [clean, bk] = await Promise.all([getState(db, 'cleanup'), getState(db, 'backup')]);
  let rows = null;
  try {
    const r = await db.prepare('SELECT (SELECT count(*) FROM people) + (SELECT count(*) FROM grants) + (SELECT count(*) FROM levels) + (SELECT count(*) FROM tokens) + (SELECT count(*) FROM log) AS n').first();
    rows = r?.n ?? null;
  } catch { /* tallene er valgfrie */ }
  let latest = null;
  if (env.BACKUP) { try { latest = await latestBackup(env.BACKUP); } catch { latest = null; } }
  const ageH = latest ? Math.max(0, (now - Date.parse(latest + 'T03:17:00Z')) / HOUR) : null;
  const backupState = !env.BACKUP || !latest ? 'never' : ageH > 26 ? 'late' : 'ok';
  const jobs = { cleanup: jobState(clean, now), backup: env.BACKUP ? jobState(bk, now) : 'never' };
  const ok = jobs.cleanup !== 'failed' && jobs.backup === 'ok' && backupState === 'ok';
  const state = ok ? 'ok' : 'degraded';
  const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);
  const next = new Date(now); next.setUTCHours(3, 17, 0, 0); if (next.getTime() <= now) next.setUTCDate(next.getUTCDate() + 1);
  const detail = (id, s) => ({ id, state: jobs[id], last_at: iso(s?.at), ok_at: s?.ok ? iso(s.at) : null, next_at: next.toISOString(), ms: null, n: null, every_h: 24, error: s?.ok === false ? 'jobben feilet' : null });
  return {
    schema: 'hofstadnet-status/1', service: 'account', version: null, at: new Date(now).toISOString(),
    ok: state === 'ok', state, jobs,
    sources: null,
    api_24h: { requests: null, errors: null, slow: null, avg_ms: null },
    slo_28d: {}, errors: {},
    backup: { state: backupState, age_h: ageH == null ? null : Math.round(ageH * 10) / 10 },
    size: { db_bytes: null, rows },
    detail: { jobs: [detail('cleanup', clean), detail('backup', bk)] },
  };
}

/** Sender sammendraget. Gir { ok } eller { skipped }, og kaster aldri. */
export async function report(env, now = Date.now(), timeoutMs = 10000) {
  if (!env.STATUS?.report) return { skipped: 'ingen binding' };
  let timer;
  try {
    const snap = await snapshot(env, now);
    const r = await Promise.race([env.STATUS.report(snap), new Promise((_, no) => { timer = setTimeout(() => no(new Error('tidsavbrudd')), timeoutMs); })]);
    // Bare { ok: true } betyr at Status har godtatt og lagret rapporten. Avslag og tomt svar er feil.
    if (r?.ok !== true) return { ok: false, error: r?.ok === false ? `avvist: ${String(r.error || 'ukjent').slice(0, 80)}` : 'ingen kvittering' };
    return { ok: true, state: snap.state };
  } catch (e) {
    return { ok: false, error: e?.message === 'tidsavbrudd' ? 'tidsavbrudd' : (e?.name || 'Error') };
  } finally { clearTimeout(timer); }
}

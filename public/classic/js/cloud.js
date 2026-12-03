// Cloud saves and shared coasters on Supabase, with no email or password: each browser signs in
// anonymously. Everything here is optional. The game keeps working from this browser's storage
// when the cloud cannot be reached, and catches up the next time it can.
const URL_BASE = 'https://jwnmiydswbrzwxeofuls.supabase.co';
const KEY = 'sb_publishable_tFOsEfet-S2enbKpLZRwaA_98H2J_Gm'; // publishable key: safe in the browser, access is limited by row level security
const AUTH_KEY = 'tuneland.auth';

let session = null;
try { session = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch { session = null; }
const keep = s => { session = s; try { localStorage.setItem(AUTH_KEY, JSON.stringify(s)); } catch { /* blocked */ } };

async function call(path, { method = 'GET', body, auth = true, prefer, timeout = 6000 } = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
  const headers = { apikey: KEY, 'Content-Type': 'application/json' };
  if (auth && session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  if (prefer) headers.Prefer = prefer;
  try {
    const r = await fetch(URL_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    const text = await r.text(), data = text ? JSON.parse(text) : null;
    if (!r.ok) throw new Error(data?.message || data?.msg || `Cloud error ${r.status}`);
    return data;
  } finally { clearTimeout(timer); }
}
const fromAuth = d => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: d.user?.id });

// A valid session: reuse it, refresh it, or create a new anonymous player.
let pending = null, downUntil = 0;
export function ensureSession() {
  if (session?.access_token && session.expires_at - Date.now() > 60_000) return Promise.resolve(session);
  if (pending) return pending;
  if (Date.now() < downUntil) return Promise.reject(new Error('The cloud is not reachable right now.'));
  pending = (async () => {
    if (session?.refresh_token) {
      try { keep(fromAuth(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token }, auth: false }))); return session; }
      catch { /* refresh token no longer valid: start a new anonymous player below */ }
    }
    keep(fromAuth(await call('/auth/v1/signup', { method: 'POST', body: { data: {} }, auth: false })));
    return session;
  })().catch(err => { downUntil = Date.now() + 60_000; throw err; }).finally(() => { pending = null; }); // wait a minute before trying again
  return pending;
}
export const userId = () => session?.user || null;

// ---- progress ----
export async function pullProfile() {
  await ensureSession();
  const rows = await call(`/rest/v1/profiles?id=eq.${session.user}&select=data,updated_at`);
  return rows?.[0] ? { data: rows[0].data, updatedAt: Date.parse(rows[0].updated_at) } : null;
}
let pushTimer = null, lastPushed = '';
// Saves are batched: the latest progress goes up two seconds after the last change.
export function queueProfile(p) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    const data = JSON.stringify(p); if (data === lastPushed) return;
    try {
      await ensureSession();
      await call('/rest/v1/profiles', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { id: session.user, data: p, updated_at: new Date(p.updatedAt || Date.now()).toISOString() } });
      lastPushed = data;
    } catch { /* offline: the next change tries again */ }
  }, 2000);
}

// ---- shared coasters ----
export async function shareCoaster(song, author) {
  await ensureSession();
  const rows = await call('/rest/v1/coasters?select=id', { method: 'POST', prefer: 'return=representation', body: { owner: session.user, song, author: String(author || '').slice(0, 24), title: String(song.title || '').slice(0, 40) } });
  return rows[0].id;
}
export async function fetchCoaster(id) {
  if (!/^[a-z0-9]{6,16}$/.test(id)) throw new Error('That share link looks broken.');
  const rows = await call(`/rest/v1/coasters?id=eq.${id}&select=id,song,author,title,owner,rides`, { auth: !!session });
  if (!rows?.length) throw new Error('That coaster could not be found. It may have been removed.');
  return rows[0];
}
export async function countRide(id) {
  try { if (session) await ensureSession(); await call('/rest/v1/rpc/count_ride', { method: 'POST', body: { coaster_id: id }, auth: !!session }); } catch { /* not important */ }
}
// How many times other people have ridden each coaster you shared.
export async function myRides() {
  await ensureSession();
  return (await call(`/rest/v1/coasters?owner=eq.${session.user}&select=id,title,rides`)) || [];
}

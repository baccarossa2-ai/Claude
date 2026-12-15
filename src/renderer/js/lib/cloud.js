// Account della palestra nel cloud: lo stesso account si apre su più computer e telefoni
// (segreteria, collaboratori, titolare) e i dati restano allineati su tutti i dispositivi.
// Ogni elemento (atleta, ricevuta, disciplina, chiusura…) viaggia da solo: chi lo modifica per
// ultimo vince, e i numeri delle ricevute li assegna il server, così due postazioni non
// emettono mai lo stesso numero. Senza internet si lavora lo stesso: le modifiche partono
// appena torna la connessione.

const API = 'https://efcwccddvsuyhgfurduy.supabase.co/rest/v1/rpc/';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVmY3djY2RkdnN1eWhnZnVyZHV5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwNzUzNTIsImV4cCI6MjA4NDY1MTM1Mn0.yqEATdkk4OTHGlcckjam0SqFTTFv_GsTENf9q1qLMsE';

export const ARRAY_COLLS = ['disciplines', 'clients', 'receipts', 'reminders', 'templates', 'activity'];
export const SHARED_SETTINGS = ['reminderDays', 'receipts', 'reminderTemplate', 'birthdayTemplate', 'country', 'pauseMonths'];
const MEDIA_FIELDS = { clients: ['foto'], disciplines: ['immagineCustom'] };

let db = null;            // collegato da attach() per evitare dipendenze circolari
let state = { status: 'off', lastSync: 0, error: '', pending: 0 };
const listeners = new Set();
let pushTimer = null;
let pullTimer = null;
let busy = false;
let started = false;   // solo la finestra principale sincronizza
let again = false;

export class CloudError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

const MESSAGES = {
  ATHLOS_LOGIN: 'Wrong email or password.',
  ATHLOS_EXISTS: 'An account with this email already exists. Use Sign in.',
  ATHLOS_EMAIL: 'Enter a valid email address.',
  ATHLOS_PASSWORD: 'The password must be at least 6 characters.',
  ATHLOS_NAME: 'Enter the name of your club.',
  ATHLOS_LOCKED: 'Too many attempts. Try again in 15 minutes.',
  ATHLOS_SESSION: 'Your session has expired. Sign in again.',
  ATHLOS_TOO_BIG: 'File too large to sync.',
  NETWORK: 'No internet connection. Check the network and try again.',
};

export function errorText(err) {
  return MESSAGES[err && err.code] || (err && err.message) || 'Unexpected error';
}

async function rpc(fn, args, { timeout = 20000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetch(API + fn, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: ctl.signal,
    });
  } catch {
    throw new CloudError('NETWORK');
  } finally {
    clearTimeout(t);
  }
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    const msg = body && body.message ? String(body.message) : `HTTP ${res.status}`;
    const code = /^ATHLOS_[A-Z_]+$/.test(msg) ? msg : (res.status >= 500 ? 'NETWORK' : 'SERVER');
    throw new CloudError(code, MESSAGES[code] || msg);
  }
  return body;
}

export function deviceName() {
  const ua = navigator.userAgent || '';
  const kind = /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : 'PC';
  return `${kind} · ${new Date().toISOString().slice(0, 10)}`;
}

// ------------------------------------------------------------------ account
export async function register(name, email, password) {
  return rpc('athlos_register', { p_name: name, p_email: email, p_password: password, p_device: deviceName() });
}
export async function login(email, password) {
  return rpc('athlos_login', { p_email: email, p_password: password, p_device: deviceName() });
}
export async function changePassword(oldPw, newPw) {
  return rpc('athlos_change_password', { p_token: account().token, p_old: oldPw, p_new: newPw });
}

export function account() {
  return (db && db.settings && db.settings.cloud) || null;
}
export const isLinked = () => !!(account() && account().token);

export function onStatus(cb) { listeners.add(cb); cb(state); return () => listeners.delete(cb); }
function setState(patch) {
  state = { ...state, ...patch };
  for (const cb of listeners) { try { cb(state); } catch (err) { console.error(err); } }
}
export const status = () => state;

// ------------------------------------------------------------------ impronte locali
// Per ogni elemento ricordiamo l'impronta dell'ultima versione allineata col cloud e la sua
// revisione: così al riavvio sappiamo cosa è cambiato mentre eravamo offline.
const shadowKey = () => `athlos.cloud.${account().gymId}`;
let shadow = null;   // Map key -> { h, r }
let lastRev = 0;
let mediaDone = null;

function loadShadow() {
  shadow = new Map();
  lastRev = 0;
  mediaDone = new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(shadowKey()) || 'null');
    if (raw) {
      for (const [k, h, r] of raw.items || []) shadow.set(k, { h, r });
      lastRev = Number(raw.rev) || 0;
      for (const m of raw.media || []) mediaDone.add(m);
    }
  } catch { /* impronte non leggibili: si riallinea tutto */ }
}
let saveShadowTimer = null;
function saveShadow() {
  clearTimeout(saveShadowTimer);
  saveShadowTimer = setTimeout(() => {
    try {
      localStorage.setItem(shadowKey(), JSON.stringify({ rev: lastRev, items: [...shadow].map(([k, v]) => [k, v.h, v.r]), media: [...mediaDone] }));
    } catch (err) { console.warn('Impronte cloud non salvate', err); }
  }, 300);
}
export function resetShadow() {
  if (!isLinked()) return;
  try { localStorage.removeItem(shadowKey()); } catch { /* niente */ }
  loadShadow();
}

function hash(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + str.length.toString(36);
}

// tutti i documenti locali che vanno nel cloud: [coll, id, data]
function localDocs() {
  const out = [];
  for (const col of ARRAY_COLLS) {
    for (const it of db.get(col) || []) if (it && it.id) out.push([col, String(it.id), it]);
  }
  for (const [k, v] of Object.entries(db.get('closures') || {})) out.push(['closures', k, v]);
  out.push(['company', 'main', db.get('company')]);
  const s = db.settings || {};
  const shared = {};
  for (const k of SHARED_SETTINGS) if (s[k] !== undefined) shared[k] = s[k];
  out.push(['settings', 'shared', shared]);
  return out;
}

// ------------------------------------------------------------------ invio
async function push() {
  const docs = [];
  const seen = new Set();
  for (const [coll, id, data] of localDocs()) {
    const k = coll + '\u0001' + id;
    seen.add(k);
    const json = JSON.stringify(data);
    const h = hash(json);
    const prev = shadow.get(k);
    if (!prev || prev.h !== h) docs.push({ k, h, doc: { coll, id, data: JSON.parse(json) } });
  }
  for (const [k, v] of shadow) {
    if (seen.has(k) || v.h === 'deleted') continue;
    const [coll, id] = k.split('\u0001');
    if (coll === 'company' || coll === 'settings') continue;
    docs.push({ k, h: 'deleted', doc: { coll, id, data: null, deleted: true } });
  }
  setState({ pending: docs.length });
  for (let i = 0; i < docs.length; i += 150) {
    const chunk = docs.slice(i, i + 150);
    await rpc('athlos_push', { p_token: account().token, p_docs: chunk.map(d => d.doc), p_device: deviceName() }, { timeout: 60000 });
    for (const d of chunk) shadow.set(d.k, { h: d.h, r: (shadow.get(d.k) || {}).r || 0 });
    setState({ pending: Math.max(0, docs.length - i - chunk.length) });
    saveShadow();
  }
  if (docs.length) await pushMedia();
  return docs.length;
}

function mediaRefs() {
  const refs = new Set();
  for (const [col, fields] of Object.entries(MEDIA_FIELDS)) {
    for (const it of db.get(col) || []) for (const f of fields) if (it && it[f]) refs.add(it[f]);
  }
  const co = db.get('company');
  if (co && co.logo) refs.add(co.logo);
  return [...refs].filter(n => typeof n === 'string' && /^[\w.-]+$/.test(n));
}

async function blobToB64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

async function pushMedia() {
  for (const name of mediaRefs()) {
    if (mediaDone.has(name)) continue;
    try {
      const res = await fetch(window.athlos.media.url(name));
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size > 5_500_000) { mediaDone.add(name); continue; }
      await rpc('athlos_media_put', { p_token: account().token, p_name: name, p_b64: await blobToB64(blob) }, { timeout: 90000 });
      mediaDone.add(name);
      saveShadow();
    } catch (err) {
      if (err.code === 'NETWORK') throw err;
      console.warn('Immagine non sincronizzata', name, err);
    }
  }
}

async function pullMedia() {
  let got = 0;
  for (const name of mediaRefs()) {
    if (mediaDone.has(name)) continue;
    try {
      if (await window.athlos.media.exists(name)) { mediaDone.add(name); continue; }
      const b64 = await rpc('athlos_media_get', { p_token: account().token, p_name: name }, { timeout: 90000 });
      if (!b64) continue;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await window.athlos.media.saveAs(name, bytes);
      mediaDone.add(name);
      got++;
    } catch (err) {
      if (err.code === 'NETWORK') throw err;
      console.warn('Immagine non scaricata', name, err);
    }
  }
  if (got) saveShadow();
  return got;
}

// ------------------------------------------------------------------ ricezione
function applyDocs(docs) {
  const touched = new Set();
  const local = new Map(localDocs().map(([c, id, d]) => [c + '\u0001' + id, d]));
  for (const d of docs) {
    const k = d.coll + '\u0001' + d.id;
    const prev = shadow.get(k);
    if (prev && prev.r >= d.rev) continue;
    const json = d.deleted ? null : JSON.stringify(d.data);
    const h = d.deleted ? 'deleted' : hash(json);
    shadow.set(k, { h, r: d.rev });
    // stessa identica versione già presente qui: niente da fare
    if (!d.deleted && local.has(k) && hash(JSON.stringify(local.get(k))) === h) continue;
    if (ARRAY_COLLS.includes(d.coll)) {
      const arr = db.get(d.coll) || [];
      const i = arr.findIndex(x => x && String(x.id) === d.id);
      if (d.deleted) { if (i >= 0) arr.splice(i, 1); else continue; }
      else if (i >= 0) arr[i] = d.data;
      else arr.push(d.data);
      db.all[d.coll] = arr;
    } else if (d.coll === 'closures') {
      const map = db.get('closures') || {};
      if (d.deleted) delete map[d.id]; else map[d.id] = d.data;
      db.all.closures = map;
    } else if (d.coll === 'company' && d.data) {
      db.all.company = d.data;
    } else if (d.coll === 'settings' && d.data) {
      for (const key of SHARED_SETTINGS) if (d.data[key] !== undefined) db.settings[key] = d.data[key];
    } else continue;
    touched.add(d.coll);
  }
  return touched;
}

async function pull() {
  let since = Math.max(0, lastRev - 100);   // un piccolo margine per le scritture arrivate fuori ordine
  const touched = new Set();
  let gymName = '';
  for (let guard = 0; guard < 200; guard++) {
    const res = await rpc('athlos_pull', { p_token: account().token, p_since: since, p_limit: 1000 }, { timeout: 60000 });
    const docs = (res && res.docs) || [];
    gymName = (res && res.gym) || gymName;
    for (const c of applyDocs(docs)) touched.add(c);
    for (const d of docs) lastRev = Math.max(lastRev, Number(d.rev) || 0);
    if (docs.length < 1000) break;
    since = docs[docs.length - 1].rev;
  }
  saveShadow();
  if (touched.size) await db.applyRemote([...touched]);
  if (gymName && account() && account().name !== gymName) { db.settings.cloud.name = gymName; await db.saveLocal('settings'); }
  return touched;
}

// ------------------------------------------------------------------ ciclo
export async function syncNow() {
  if (!isLinked()) return;
  if (busy) { again = true; return; }
  busy = true;
  setState({ status: 'syncing' });
  try {
    await push();
    const touched = await pull();
    // un elemento arrivato dal cloud potrebbe riferirsi a foto non ancora qui
    const gotMedia = await pullMedia();
    if (gotMedia) await db.applyRemote(['clients', 'company', 'disciplines']);
    void touched;
    setState({ status: 'ok', lastSync: Date.now(), error: '' });
  } catch (err) {
    if (err.code === 'ATHLOS_SESSION') setState({ status: 'expired', error: errorText(err) });
    else setState({ status: navigator.onLine === false || err.code === 'NETWORK' ? 'offline' : 'error', error: errorText(err) });
  } finally {
    busy = false;
    if (again) { again = false; setTimeout(syncNow, 50); }
  }
}

export function schedulePush() {
  if (!started || !isLinked()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(syncNow, 600);
}

function loop() {
  clearTimeout(pullTimer);
  if (!started || !isLinked()) return;
  const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const delay = state.status === 'offline' ? 15000 : visible ? 5000 : 30000;
  pullTimer = setTimeout(async () => { await syncNow(); loop(); }, delay);
}

export function attach(dbRef) { db = dbRef; }

// prima sincronizzazione dopo l'accesso: i dati del cloud sostituiscono quelli del dispositivo
export async function firstDownload(onProgress) {
  loadShadow();
  shadow.clear();
  lastRev = 0;
  const touched = await pull();
  if (onProgress) onProgress(0.8);
  await pullMedia();
  return touched;
}

export async function start() {
  if (!isLinked()) { setState({ status: 'off' }); return; }
  if (started) return;
  started = true;
  if (!shadow) loadShadow();
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  await syncNow();
  loop();
}

export async function nextNumber(key, min) {
  if (!isLinked()) return min;
  try {
    const v = await rpc('athlos_next_number', { p_token: account().token, p_key: key, p_min: min }, { timeout: 8000 });
    return Math.max(Number(v) || min, min);
  } catch (err) {
    console.warn('Numero assegnato in locale (cloud non raggiungibile)', err);
    return min;
  }
}

// l'ultima ricevuta della serie è stata eliminata: il suo numero torna libero
export async function releaseNumber(key, val) {
  if (!isLinked()) return;
  try { await rpc('athlos_release_number', { p_token: account().token, p_key: key, p_val: val }, { timeout: 8000 }); } catch (err) { console.warn(err); }
}

export async function signOut() {
  const acc = account();
  if (acc && acc.token) { try { await rpc('athlos_logout', { p_token: acc.token }, { timeout: 6000 }); } catch { /* offline: la sessione scade da sola */ } }
  clearTimeout(pullTimer);
  clearTimeout(pushTimer);
  started = false;
  setState({ status: 'off' });
}

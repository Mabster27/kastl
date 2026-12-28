// Verbindung zu OneDrive und Dropbox. Die Anmeldung läuft direkt beim Anbieter
// (Verfahren: OAuth mit PKCE). Die App sieht nie dein Passwort und hat nur
// Zugriff auf ihren eigenen Ordner, nicht auf deine übrigen Dateien.
import { kv } from './store.js';

export class NeedLogin extends Error {}
export class Conflict extends Error {}
const cfg = () => globalThis.KASTL_CONFIG || {};
export const redirect = () => location.origin + location.pathname.replace(/index\.html$/, '');
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = () => b64(crypto.getRandomValues(new Uint8Array(48)));

async function call(url, opt = {}) {
  let r;
  for (let i = 0; ; i++) {
    r = await fetch(url, opt);
    if ((r.status !== 429 && r.status < 500) || i >= 3) return r;
    const wait = Math.min(60, +r.headers.get('Retry-After') || 2 ** i);
    await new Promise(ok => setTimeout(ok, wait * 1000));
  }
}
const fail = async (r, what) => { throw new Error(`${what} (Fehler ${r.status}): ${(await r.text()).slice(0, 160)}`); };

const PROVIDERS = {
  dropbox: {
    label: 'Dropbox', id: () => cfg().dropboxAppKey,
    auth: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token',
    extra: { token_access_type: 'offline' },
    async rev(t, path) {
      const r = await call('https://api.dropboxapi.com/2/files/get_metadata', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: '/' + path }) });
      if (r.status === 409) return null;
      if (!r.ok) await fail(r, 'Dropbox antwortet nicht wie erwartet');
      return (await r.json()).rev;
    },
    async get(t, path) {
      const r = await call('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': JSON.stringify({ path: '/' + path }) } });
      if (r.status === 409) return null;
      if (!r.ok) await fail(r, 'Laden aus Dropbox fehlgeschlagen');
      return { rev: JSON.parse(r.headers.get('dropbox-api-result') || '{}').rev, bytes: new Uint8Array(await r.arrayBuffer()) };
    },
    async put(t, path, bytes, rev) {
      const mode = rev === undefined ? 'overwrite' : rev ? { '.tag': 'update', update: rev } : 'add';
      const r = await call('https://content.dropboxapi.com/2/files/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: '/' + path, mode, autorename: false, mute: true }) }, body: bytes });
      if (r.status === 409) { const e = await r.text(); if (e.includes('conflict')) throw new Conflict(); throw new Error(e.includes('insufficient_space') ? 'Deine Dropbox ist voll.' : 'Speichern in Dropbox fehlgeschlagen: ' + e.slice(0, 160)); }
      if (!r.ok) await fail(r, 'Speichern in Dropbox fehlgeschlagen');
      return (await r.json()).rev;
    },
    async list(t, dir) {
      const out = new Set(); let url = 'https://api.dropboxapi.com/2/files/list_folder', body = { path: '/' + dir };
      for (;;) {
        const r = await call(url, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.status === 409) return out;
        if (!r.ok) await fail(r, 'Dropbox antwortet nicht wie erwartet');
        const j = await r.json(); j.entries.forEach(e => out.add(e.name));
        if (!j.has_more) return out;
        url = 'https://api.dropboxapi.com/2/files/list_folder/continue'; body = { cursor: j.cursor };
      }
    },
  },
  onedrive: {
    label: 'OneDrive', id: () => cfg().onedriveClientId,
    auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    extra: { scope: 'Files.ReadWrite.AppFolder offline_access' },
    root: 'https://graph.microsoft.com/v1.0/me/drive/special/approot',
    async meta(t, path) {
      const r = await call(`${this.root}:/${path}`, { headers: { Authorization: 'Bearer ' + t }, cache: 'no-store' });
      if (r.status === 404) return null;
      if (!r.ok) await fail(r, 'OneDrive antwortet nicht wie erwartet');
      return r.json();
    },
    async rev(t, path) { return (await this.meta(t, path))?.eTag ?? null; },
    async get(t, path) {
      // Direkter Abruf leitet um und wird vom Browser geblockt, daher über die Download-Adresse
      const m = await this.meta(t, path); if (!m) return null;
      const r = await call(m['@microsoft.graph.downloadUrl']);
      if (!r.ok) await fail(r, 'Laden aus OneDrive fehlgeschlagen');
      return { rev: m.eTag, bytes: new Uint8Array(await r.arrayBuffer()) };
    },
    async put(t, path, bytes, rev) {
      const headers = { Authorization: 'Bearer ' + t, 'Content-Type': 'application/octet-stream' };
      if (rev) headers['If-Match'] = rev;
      const r = await call(`${this.root}:/${path}:/content`, { method: 'PUT', headers, body: bytes });
      if (r.status === 412 || r.status === 409) throw new Conflict();
      if (r.status === 507) throw new Error('Dein OneDrive ist voll.');
      if (!r.ok) await fail(r, 'Speichern in OneDrive fehlgeschlagen');
      return (await r.json()).eTag;
    },
    async list(t, dir) {
      const out = new Set(); let url = `${this.root}:/${dir}:/children?$select=name&$top=999`;
      while (url) {
        const r = await call(url, { headers: { Authorization: 'Bearer ' + t }, cache: 'no-store' });
        if (r.status === 404) return out;
        if (!r.ok) await fail(r, 'OneDrive antwortet nicht wie erwartet');
        const j = await r.json(); j.value.forEach(e => out.add(e.name)); url = j['@odata.nextLink'];
      }
      return out;
    },
  },
};
export const providers = PROVIDERS;

async function tokenCall(p, body) {
  const r = await fetch(p.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: p.id(), ...body }) });
  const j = await r.json().catch(() => ({}));
  if (r.status >= 500) throw new Error(`${p.label} ist gerade nicht erreichbar.`);
  if (!r.ok) throw new NeedLogin(j.error_description || j.error || 'Anmeldung nötig');
  return j;
}
/** Leitet zur Anmeldeseite des Anbieters weiter. */
export async function login(name) {
  const p = PROVIDERS[name], verifier = rand(), state = rand();
  localStorage.setItem('kastl-login', JSON.stringify({ name, verifier, state }));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.assign(p.auth + '?' + new URLSearchParams({ client_id: p.id(), response_type: 'code', redirect_uri: redirect(), state, code_challenge: challenge, code_challenge_method: 'S256', ...p.extra }));
}
/** Nach der Rückkehr von der Anmeldeseite: Code gegen Zugang tauschen. */
export async function finishLogin() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  history.replaceState(null, '', redirect());
  let w; try { w = JSON.parse(localStorage.getItem('kastl-login')); } catch {}
  localStorage.removeItem('kastl-login');
  if (q.has('error')) throw new Error(q.get('error') === 'access_denied' ? 'Die Anmeldung wurde abgebrochen.' : q.get('error_description') || q.get('error'));
  if (!w || w.state !== q.get('state')) throw new Error('Die Anmeldung passt nicht zu dieser Sitzung. Bitte noch einmal verbinden.');
  const j = await tokenCall(PROVIDERS[w.name], { grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect(), code_verifier: w.verifier });
  const old = await kv.get('cloud');
  await kv.set('cloud', { name: w.name, access: j.access_token, refresh: j.refresh_token, until: Date.now() + j.expires_in * 1000, rev: old?.name === w.name ? old.rev : undefined });
  return w.name;
}
export async function connect() {
  let c = await kv.get('cloud');
  if (!c) return null;
  const p = PROVIDERS[c.name];
  if (c.until < Date.now() + 120000) {
    if (!c.refresh) throw new NeedLogin();
    const j = await tokenCall(p, { grant_type: 'refresh_token', refresh_token: c.refresh, ...(c.name === 'onedrive' ? { scope: p.extra.scope } : {}) });
    c = { ...c, access: j.access_token, refresh: j.refresh_token || c.refresh, until: Date.now() + j.expires_in * 1000 };
    await kv.set('cloud', c);
  }
  const t = c.access;
  return { name: c.name, label: p.label, lastRev: c.rev, rev: x => p.rev(t, x), get: x => p.get(t, x), put: (x, b, r) => p.put(t, x, b, r), list: d => p.list(t, d),
    remember: async rev => kv.set('cloud', { ...(await kv.get('cloud')), rev }) };
}
export const disconnect = () => kv.del('cloud');

// Datenhaltung. Alles liegt in IndexedDB (Datenbank im Browser) und zusätzlich
// im Arbeitsspeicher, damit die Oberfläche sofort reagiert.
// Jeder Datensatz trägt `mod` (letzte Änderung in ms). Gelöschtes bleibt als
// Markierung { id, mod, del: 1 } stehen, damit andere Geräte davon erfahren.
import { newId, sha1, mimeOf } from './util.js';
import { BUILTIN } from './notetypes.js';

export const TABLES = ['decks', 'notetypes', 'notes', 'cards', 'reviews', 'media', 'prefs'];
export const S = Object.fromEntries(TABLES.map(t => [t, new Map()]));
let idb;
const listeners = new Set();
export const onChange = f => listeners.add(f);
const emit = () => listeners.forEach(f => f());
export const local = { version: 0 }; // zählt Änderungen, für den Abgleich

const wrap = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error || new Error('Speichern fehlgeschlagen')); });

export async function open(name = 'kastl') {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => {
    for (const t of TABLES) r.result.createObjectStore(t, { keyPath: 'id' });
    r.result.createObjectStore('blobs', { keyPath: 'hash' });
    r.result.createObjectStore('kv');
  };
  idb = await wrap(r);
  const tx = idb.transaction(TABLES);
  await Promise.all(TABLES.map(async t => { for (const rec of await wrap(tx.objectStore(t).getAll())) S[t].set(rec.id, rec); }));
  const missing = BUILTIN.filter(n => !S.notetypes.has(n.id));
  if (missing.length) await writeRaw({ notetypes: missing });
}

/** Schreibt Datensätze unverändert (ohne neuen Zeitstempel). */
export async function writeRaw(byTable) {
  const names = Object.keys(byTable).filter(t => byTable[t].length);
  if (!names.length) return;
  for (const t of names) for (const r of byTable[t]) S[t].set(r.id, r);
  const tx = idb.transaction(names, 'readwrite');
  for (const t of names) { const s = tx.objectStore(t); for (const r of byTable[t]) s.put(r); }
  await done(tx);
}
/** Speichert geänderte Datensätze: save({ cards: [c], reviews: [r] }) */
export async function save(byTable) {
  const now = Date.now();
  for (const t in byTable) for (const r of byTable[t]) r.mod = Math.max(now, (S[t].get(r.id)?.mod || 0) + 1);
  local.version++;
  const p = writeRaw(byTable);
  emit();
  return p;
}
export const remove = byTable => save(Object.fromEntries(Object.entries(byTable).map(([t, ids]) => [t, ids.map(id => ({ id, del: 1 }))])));

export const all = t => [...S[t].values()].filter(r => !r.del);
export const get = (t, id) => { const r = S[t].get(id); return r && !r.del ? r : undefined; };
export const pref = (id, dflt) => get('prefs', id)?.value ?? dflt;
export const setPref = (id, value) => save({ prefs: [{ id, value }] });

export const kv = {
  get: k => wrap(idb.transaction('kv').objectStore('kv').get(k)),
  set: (k, v) => { const tx = idb.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); return done(tx); },
  del: k => { const tx = idb.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); return done(tx); },
};

// --- Medien: Dateiname → Inhalt (über Prüfsumme, gleiche Bilder nur einmal) ---
export const blobs = {
  get: hash => wrap(idb.transaction('blobs').objectStore('blobs').get(hash)),
  keys: async () => new Set(await wrap(idb.transaction('blobs').objectStore('blobs').getAllKeys())),
  put: rows => { const tx = idb.transaction('blobs', 'readwrite'); for (const r of rows) tx.objectStore('blobs').put(r); return done(tx); },
};
export async function addMedia(name, bytes) {
  const buf = bytes.buffer ? bytes.slice().buffer : bytes;
  const hash = await sha1(buf);
  await blobs.put([{ hash, buf }]);
  await save({ media: [{ id: name, hash, size: buf.byteLength }] });
  return name;
}
const urls = new Map();
export async function mediaUrl(name) {
  const m = get('media', name) || get('media', name.normalize('NFC'));
  if (!m) return null;
  if (!urls.has(m.hash)) {
    const b = await blobs.get(m.hash);
    if (!b) return null; // noch nicht aus der Cloud geladen
    urls.set(m.hash, URL.createObjectURL(new Blob([b.buf], { type: mimeOf(m.id) })));
  }
  return urls.get(m.hash);
}

// --- Decks ---
export const deckByName = name => all('decks').find(d => d.name === name);
export async function ensureDeck(name) {
  name = name.split('::').map(s => s.trim()).filter(Boolean).join('::') || 'Allgemein';
  const have = deckByName(name);
  if (have) return have;
  if (name.includes('::')) await ensureDeck(name.split('::').slice(0, -1).join('::'));
  const d = { id: newId(), name, color: all('decks').filter(x => !x.name.includes('::')).length % 6 };
  await save({ decks: [d] });
  return d;
}
/** Dieses Deck und alle Unterdecks. */
export function deckIds(deck) {
  if (!deck) return null;
  return new Set(all('decks').filter(d => d.name === deck.name || d.name.startsWith(deck.name + '::')).map(d => d.id));
}
export async function wipeLocal() {
  const names = [...TABLES, 'blobs', 'kv'];
  const tx = idb.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  await done(tx);
}

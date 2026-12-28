// Anki-Dateien (.apkg = Deck, .colpkg = ganze Sammlung) lesen und schreiben.
// Beide sind ZIP-Archive mit einer SQLite-Datenbank und durchnummerierten Medien.
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { decompress as unzstd } from 'fzstd';
import { S, all, get, save, blobs } from './store.js';
import { sha1, dayStart, addDays, DAY, newGuid, newId, stripHtml } from './util.js';
import { wantedOrds } from './template.js';

let sqlLib;
const sql = () => (sqlLib ||= initSqlJs({ locateFile: () => globalThis.KASTL_WASM || 'sql-wasm.wasm' }));

// Minimaler Leser für Protobuf (Googles Binärformat, das neuere Anki-Versionen nutzen)
function proto(b) {
  const out = {}; let i = 0;
  const varint = () => { let r = 0, m = 1, x; do { x = b[i++]; r += (x & 127) * m; m *= 128; } while (x & 128); return r; };
  while (i < b.length) {
    const key = varint(), no = Math.floor(key / 8), wt = key & 7;
    let v;
    if (wt === 0) v = varint();
    else if (wt === 2) { const n = varint(); v = b.subarray(i, i + n); i += n; }
    else if (wt === 5) { v = b.subarray(i, i + 4); i += 4; }
    else if (wt === 1) { v = b.subarray(i, i + 8); i += 8; }
    else throw new Error('Unbekanntes Format in der Anki-Datei.');
    (out[no] ||= []).push(v);
  }
  return out;
}
const str = v => v && v[0] instanceof Uint8Array ? strFromU8(v[0]) : '';
const isZstd = b => b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;

export async function readPackage(bytes, progress = () => {}) {
  let names = [];
  const want = new Set(['collection.anki21b', 'collection.anki21', 'collection.anki2', 'media']);
  let head;
  try { head = unzipSync(bytes, { filter: f => { names.push(f.name); return want.has(f.name); } }); }
  catch { throw new Error('Das ist keine lesbare Anki-Datei. Exportiere in Anki als „.apkg“ oder „.colpkg“.'); }
  const file = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].find(n => head[n]);
  if (!file) throw new Error('In der Datei steckt keine Anki-Sammlung.');
  progress('Karten werden gelesen');
  const SQL = await sql();
  const db = new SQL.Database(file.endsWith('b') ? unzstd(head[file]) : head[file]);
  // Anki benutzt eine eigene Sortierregel („unicase“), die SQLite hier nicht kennt. Zum Lesen brauchen wir sie nicht.
  db.run("PRAGMA writable_schema=1; UPDATE sqlite_master SET sql=replace(sql,'COLLATE unicase',''); PRAGMA writable_schema=RESET;");
  const rows = q => { const st = db.prepare(q), out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out; };
  const has = t => rows(`SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='${t}'`)[0].n > 0;
  const col = rows('SELECT * FROM col')[0];

  const decks = new Map(), types = new Map();
  if (has('notetypes')) {
    for (const d of rows('SELECT id, name FROM decks')) decks.set(d.id, d.name.replaceAll('\x1f', '::'));
    for (const n of rows('SELECT id, name, config FROM notetypes')) {
      const c = proto(n.config);
      types.set(n.id, { id: n.id, name: n.name, kind: c[1]?.[0] || 0, css: str(c[3]), fields: [], templates: [] });
    }
    for (const f of rows('SELECT ntid, ord, name FROM fields')) if (types.has(f.ntid)) types.get(f.ntid).fields[f.ord] = f.name; // Anki lässt verwaiste Einträge zurück
    for (const t of rows('SELECT ntid, ord, name, config FROM templates')) if (types.has(t.ntid)) { const c = proto(t.config); types.get(t.ntid).templates[t.ord] = { name: t.name, q: str(c[1]), a: str(c[2]) }; }
  } else {
    for (const d of Object.values(JSON.parse(col.decks))) decks.set(d.id, d.name);
    for (const m of Object.values(JSON.parse(col.models)))
      types.set(+m.id, { id: +m.id, name: m.name, kind: m.type || 0, css: m.css || '',
        fields: [...m.flds].sort((a, b) => a.ord - b.ord).map(f => f.name),
        templates: [...m.tmpls].sort((a, b) => a.ord - b.ord).map(t => ({ name: t.name, q: t.qfmt, a: t.afmt })) });
  }
  const pkg = {
    crt: col.crt * 1000, decks, types,
    notes: rows('SELECT id, guid, mid, mod, tags, flds FROM notes'),
    cards: rows('SELECT id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, data FROM cards'),
    revlog: rows('SELECT id, cid, ease, ivl, lastIvl, factor, time, type FROM revlog'), media: [],
  };
  db.close();
  if (pkg.notes.length === 1 && /update to the latest Anki|Please update/i.test(pkg.notes[0].flds)) throw new Error('Diese Datei enthält nur einen Hinweis von Anki statt Karten. Exportiere sie bitte noch einmal.');

  // Medienliste: früher JSON { "0": "bild.png" }, heute komprimiertes Protobuf
  if (head.media?.length) {
    if (head.media[0] === 0x7b) pkg.media = Object.entries(JSON.parse(strFromU8(head.media)));
    else {
      const raw = isZstd(head.media) ? unzstd(head.media) : head.media;
      pkg.media = (proto(raw)[1] || []).map((e, i) => { const p = proto(e); return [String(p[255]?.[0] ?? i), str(p[1])]; });
    }
  }
  const present = new Set(names);
  pkg.media = pkg.media.filter(([k, n]) => present.has(k) && n);
  pkg.eachMedia = async f => { // in Portionen, damit das iPhone nicht zu viel Speicher braucht
    for (let i = 0; i < pkg.media.length; i += 40) {
      const part = pkg.media.slice(i, i + 40), keys = new Set(part.map(p => p[0]));
      const files = unzipSync(bytes, { filter: x => keys.has(x.name) });
      await f(part.map(([k, name]) => ({ name: name.normalize('NFC'), bytes: isZstd(files[k]) ? unzstd(files[k]) : files[k] })));
      progress(`Bilder und Töne: ${Math.min(i + 40, pkg.media.length)} von ${pkg.media.length}`);
      await new Promise(r => setTimeout(r));
    }
  };
  return pkg;
}

const sameShape = (a, b) => a.fields.join('\x1f') === b.fields.join('\x1f') && a.templates.length === b.templates.length;

/** Übernimmt ein gelesenes Paket. Bereits vorhandene Karten behalten ihren Lernstand. */
export async function importPackage(pkg, progress = () => {}) {
  const out = { decks: [], notetypes: [], notes: [], cards: [], reviews: [] };
  const stats = { notes: 0, updated: 0, cards: 0, media: 0, reviews: 0, learned: 0 };
  const nowDay = dayStart();
  const baseDay = dayStart(pkg.crt);

  const typeMap = new Map();
  const usedTypes = new Set(pkg.notes.map(n => n.mid));
  for (const t of pkg.types.values()) {
    if (!usedTypes.has(t.id)) continue;
    let have = S.notetypes.get(t.id), id = t.id;
    if (have && !have.del && !sameShape(have, t)) { // gleiche ID, anderer Aufbau: als eigenen Typ führen
      const same = all('notetypes').find(x => x.name === t.name && sameShape(x, t));
      if (same) { typeMap.set(t.id, same.id); continue; }
      do id++; while (S.notetypes.has(id));
      have = null;
    }
    typeMap.set(t.id, id);
    if (!have || have.del) out.notetypes.push({ ...t, id });
  }

  const deckMap = new Map(), byName = new Map(all('decks').map(d => [d.name, d]));
  let color = all('decks').filter(d => !d.name.includes('::')).length;
  const realDeck = c => c.odid || c.did;
  const parents = name => { // Überdecks mit anlegen
    const p = name.split('::').slice(0, -1).join('::');
    if (!p || byName.has(p)) return;
    parents(p);
    const id = [...pkg.decks].find(([, n]) => n === p)?.[0];
    const d = { id: id > 1000 && !S.decks.has(id) ? id : newId(), name: p, color: p.includes('::') ? 0 : color++ % 6 };
    byName.set(p, d); out.decks.push(d);
  };
  const deckFor = id => {
    if (deckMap.has(id)) return deckMap.get(id);
    let name = pkg.decks.get(id) || 'Importiert';
    if (name === 'Default') name = 'Standard';
    let d = byName.get(name);
    if (!d) {
      parents(name);
      let nid = id > 1000 ? id : id + 1700000001000;
      while (S.decks.has(nid) && !S.decks.get(nid).del || out.decks.some(x => x.id === nid)) nid++;
      d = { id: nid, name, color: name.includes('::') ? 0 : color++ % 6 };
      byName.set(name, d); out.decks.push(d);
    }
    deckMap.set(id, d.id);
    return d.id;
  };

  const byGuid = new Map(all('notes').map(n => [n.guid, n]));
  const noteMap = new Map(), takenNotes = new Set();
  for (const n of pkg.notes) {
    const fields = n.flds.split('\x1f').map(s => s.normalize('NFC')), ntid = typeMap.get(n.mid);
    if (ntid === undefined) continue;
    const have = byGuid.get(n.guid);
    if (have) {
      noteMap.set(n.id, have.id);
      if (n.mod * 1000 > have.mod && have.ntid === ntid && fields.join('\x1f') !== have.fields.join('\x1f')) { out.notes.push({ ...have, fields, tags: n.tags.trim() }); stats.updated++; }
      continue;
    }
    let id = n.id;
    while (S.notes.has(id) || takenNotes.has(id)) id++;
    takenNotes.add(id); noteMap.set(n.id, id);
    out.notes.push({ id, guid: n.guid, ntid, fields, tags: n.tags.trim() }); stats.notes++;
  }

  const lastRev = new Map();
  for (const r of pkg.revlog) if (r.ease > 0) lastRev.set(r.cid, Math.max(lastRev.get(r.cid) || 0, r.id));
  const existing = new Map(all('cards').map(c => [c.nid + ':' + c.ord, c]));
  const cardMap = new Map(), takenCards = new Set();
  for (const c of pkg.cards) {
    const nid = noteMap.get(c.nid);
    if (nid === undefined) continue;
    const have = existing.get(nid + ':' + c.ord);
    const isNew = c.type === 0;
    if (have && (have.state !== 0 || isNew)) { cardMap.set(c.id, have.id); continue; }
    let id = have?.id ?? c.id;
    if (!have) while (S.cards.has(id) || takenCards.has(id)) id++;
    takenCards.add(id); cardMap.set(c.id, id);
    const due = c.odid ? c.odue : c.due;
    const rec = { id, nid, did: have?.did ?? deckFor(realDeck(c)), ord: c.ord, state: 0, due: 0, pos: isNew ? due : 0, s: 0, d: 0, ivl: 0, reps: 0, lapses: 0, step: 0, last: 0, susp: c.queue === -1 ? 1 : 0 };
    if (!isNew) {
      let mem = {}; try { mem = JSON.parse(c.data || '{}'); } catch {}
      const ivl = c.ivl > 0 ? c.ivl : 0;
      const dueMs = due > 1e9 ? due * 1000 : addDays(baseDay, due);
      // Anki-Kartentyp 1 = lernt, 2 = Wiederholung, 3 = lernt neu
      rec.state = c.type; rec.due = c.type === 2 ? dayStart(dueMs + 3600000) : dueMs; rec.ivl = ivl; rec.reps = c.reps; rec.lapses = c.lapses;
      rec.last = (mem.lrt ? mem.lrt * 1000 : 0) || lastRev.get(c.id) || Math.min(Date.now(), addDays(rec.due, -ivl));
      // Ohne FSRS-Werte aus Anki: aus Intervall und „Leichtigkeit“ abschätzen
      rec.s = mem.s || Math.max(ivl, 0.5);
      rec.d = mem.d || Math.min(10, Math.max(1, 5 + (2500 - (c.factor || 2500)) / 240));
      stats.learned++;
    }
    out.cards.push(rec); if (!have) stats.cards++;
  }
  for (const r of pkg.revlog) {
    const cid = cardMap.get(r.cid);
    if (cid === undefined || r.ease < 1 || r.ease > 4 || S.reviews.has(r.id)) continue;
    out.reviews.push({ id: r.id, cid, r: r.ease, state: [1, 2, 3, 2][r.type] ?? 2, ivl: r.ivl < 0 ? -r.ivl * 1000 : r.ivl * DAY, last: Math.max(0, r.lastIvl), t: r.time, f: r.factor }); stats.reviews++;
  }
  // „state 0“ heißt: war beim Beantworten neu. In Anki ist das der jeweils erste Eintrag einer Karte.
  const seen = new Set();
  for (const r of out.reviews.sort((a, b) => a.id - b.id)) if (!seen.has(r.cid)) { seen.add(r.cid); if (r.state === 1) r.state = 0; }

  progress('Karten werden gespeichert');
  await save(out);
  await pkg.eachMedia(async files => {
    const rows = [], media = [];
    for (const f of files) {
      const buf = f.bytes.slice().buffer, hash = await sha1(buf), have = get('media', f.name);
      if (have?.hash === hash) continue;
      rows.push({ hash, buf }); media.push({ id: f.name, hash, size: buf.byteLength }); stats.media++;
    }
    if (rows.length) { await blobs.put(rows); await save({ media }); }
  });
  return stats;
}

const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn); CREATE INDEX ix_cards_usn on cards (usn); CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid); CREATE INDEX ix_cards_sched on cards (did, queue, due); CREATE INDEX ix_revlog_cid on revlog (cid); CREATE INDEX ix_notes_csum on notes (csum);`;

/** Schreibt Decks (alle oder eine Auswahl von Deck-IDs) samt Lernstand als .apkg. */
export async function exportPackage(ids = null) {
  const SQL = await sql(), db = new SQL.Database();
  db.run(SCHEMA);
  const cards = all('cards').filter(c => !ids || ids.has(c.did)), noteIds = new Set(cards.map(c => c.nid)), cardIds = new Set(cards.map(c => c.id));
  const notes = all('notes').filter(n => noteIds.has(n.id)), typeIds = new Set(notes.map(n => n.ntid));
  const sec = Math.floor(Date.now() / 1000);
  const first = cards.reduce((m, c) => c.state === 2 ? Math.min(m, c.due) : m, Date.now());
  const crt = addDays(dayStart(first), -1);
  const models = {}, decks = {};
  for (const t of all('notetypes').filter(t => typeIds.has(t.id))) models[t.id] = {
    id: t.id, name: t.name, type: t.kind, mod: sec, usn: -1, sortf: 0, did: null, css: t.css, req: [], tags: [], vers: [],
    latexPre: '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n', latexPost: '\\end{document}',
    ...(t.stock ? { originalStockKind: t.stock } : {}),
    flds: t.fields.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
    tmpls: t.templates.map((x, ord) => ({ name: x.name, ord, qfmt: x.q, afmt: x.a, bqfmt: '', bafmt: '', did: null })),
  };
  const deck = (id, name) => ({ id, name, mod: sec, usn: -1, collapsed: false, browserCollapsed: false, desc: '', dyn: 0, conf: 1, extendNew: 0, extendRev: 0, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0] });
  decks[1] = deck(1, 'Default');
  const usedDecks = new Set(cards.map(c => c.did));
  for (const d of all('decks')) if (usedDecks.has(d.id)) decks[d.id] = deck(d.id, d.name);
  const dconf = { 1: { id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false, new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 }, rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 }, lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 } } };
  db.run('INSERT INTO col VALUES (1,?,?,?,11,0,0,0,?,?,?,?,?)', [Math.floor(crt / 1000), Date.now(), Date.now(), JSON.stringify({ nextPos: 1, schedVer: 2, sched2021: true, creationOffset: new Date(crt).getTimezoneOffset(), curDeck: 1, activeDecks: [1], curModel: null, sortType: 'noteFld', sortBackwards: false, addToCur: true, newSpread: 0, dueCounts: true, estTimes: true, collapseTime: 1200, timeLim: 0, dayLearnFirst: false }), JSON.stringify(models), JSON.stringify(decks), JSON.stringify(dconf), '{}']);
  db.run('BEGIN');
  let st = db.prepare('INSERT INTO notes VALUES (?,?,?,?,-1,?,?,?,?,0,\'\')');
  for (const n of notes) {
    const plain = stripHtml(n.fields[0] || ''), sum = parseInt((await sha1(strToU8(plain))).slice(0, 8), 16);
    st.run([n.id, n.guid || newGuid(), n.ntid, Math.floor(n.mod / 1000), n.tags ? ` ${n.tags} ` : '', n.fields.join('\x1f'), plain, sum]);
  }
  st.free();
  // Anki erwartet für neue Karten kleine, fortlaufende Nummern
  const order = new Map(cards.filter(c => c.state === 0).sort((a, b) => a.pos - b.pos || a.id - b.id).map((c, i) => [c.id, i + 1]));
  st = db.prepare('INSERT INTO cards VALUES (?,?,?,?,?,-1,?,?,?,?,?,?,?,?,0,0,0,?)');
  for (const c of cards) {
    const due = c.state === 0 ? order.get(c.id) : c.state === 2 ? Math.round((dayStart(c.due) - crt) / DAY) : Math.floor(c.due / 1000);
    const data = c.state === 0 ? '' : JSON.stringify({ s: +(+c.s).toFixed(4), d: +(+c.d).toFixed(3), lrt: Math.floor(c.last / 1000) });
    const queue = c.susp ? -1 : c.state === 3 ? 1 : c.state;
    st.run([c.id, c.nid, c.did, c.ord, Math.floor(c.mod / 1000), c.state, queue, due, Math.max(c.state === 2 ? 1 : 0, Math.round(c.ivl || 0)), c.state === 0 ? 0 : 2500, c.reps, c.lapses, c.state === 1 || c.state === 3 ? 1001 : 0, data]);
  }
  st.free();
  st = db.prepare('INSERT OR IGNORE INTO revlog VALUES (?,?,-1,?,?,?,?,?,?)');
  for (const r of all('reviews')) if (cardIds.has(r.cid))
    st.run([r.id, r.cid, r.r, r.ivl >= DAY ? Math.round(r.ivl / DAY) : -Math.round(r.ivl / 1000), Math.round(r.last || 0), r.f || Math.round(100 + ((r.d || 5) - 1) / 9 * 1000), r.t || 0, [0, 0, 1, 2][r.state]]);
  st.free(); db.run('COMMIT');

  const text = notes.map(n => n.fields.join(' ')).join(' ') + Object.values(models).map(m => m.css + JSON.stringify(m.tmpls)).join(' ');
  const files = { 'collection.anki21': db.export() }, map = {};
  db.close();
  let i = 0;
  for (const m of all('media')) {
    if (ids && !text.includes(m.id) && !text.includes(encodeURI(m.id))) continue;
    const b = await blobs.get(m.hash); if (!b) continue;
    files[i] = [new Uint8Array(b.buf), { level: 0 }]; map[i++] = m.id;
  }
  files.media = strToU8(JSON.stringify(map));
  return zipSync(files, { level: 6 });
}

/** Legt fehlende Karten einer Notiz an und entfernt überflüssige. */
export function syncCards(note, did, existing = all('cards').filter(c => c.nid === note.id)) {
  const nt = get('notetypes', note.ntid), want = wantedOrds(nt, note), have = new Map(existing.map(c => [c.ord, c]));
  let id = Math.max(Date.now(), syncCards.last || 0);
  const add = want.filter(o => !have.has(o)).map(ord => ({ id: ++id, nid: note.id, did, ord, state: 0, due: 0, pos: Math.floor(note.id / 1000), s: 0, d: 0, ivl: 0, reps: 0, lapses: 0, step: 0, last: 0, susp: 0 }));
  syncCards.last = id;
  return { add, drop: existing.filter(c => !want.includes(c.ord)).map(c => c.id) };
}

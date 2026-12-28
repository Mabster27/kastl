// Karten anlegen und bearbeiten.
import { S, all, get, save, remove, ensureDeck, addMedia, mediaUrl, pref, setPref } from './store.js';
import { BASIC, REVERSED, OCCLUSION } from './notetypes.js';
import { syncCards } from './anki.js';
import { isOcclusion, parseShapes, shapesToField } from './template.js';
import { cleanHtml } from './cardview.js';
import { h, icon, toast, sheet, ask, pickFile, segmented } from './ui.js';
import { newId, newGuid, sha1, escapeHtml, stripHtml, plural } from './util.js';

const OK = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
/** Bild übernehmen; sehr große Fotos und Apples HEIC-Format werden als JPEG verkleinert. */
export async function importImage(file) {
  let blob = file, ext = OK[file.type];
  if (!ext || (file.size > 1.2e6 && ext !== 'gif' && ext !== 'svg')) {
    const img = new Image(), u = URL.createObjectURL(file);
    try { img.src = u; await img.decode(); } catch { throw new Error('Dieses Bildformat kann der Browser nicht lesen.'); }
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
    blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .88)); ext = 'jpg';
  }
  const buf = await blob.arrayBuffer();
  return addMedia(`kastl-${(await sha1(buf)).slice(0, 16)}.${ext}`, buf);
}
const imagesOf = dt => [...(dt?.files || [])].filter(f => f.type.startsWith('image/'));

/** Textfeld mit Fett, Kursiv, Liste, Bild. Bilder lassen sich einfügen oder hineinziehen. */
function richField(label, html, big) {
  const id = 'f' + newId();
  const area = h('div.area' + (big ? '.big' : ''), { contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': id });
  const load = async v => {
    area.innerHTML = cleanHtml(v);
    for (const i of area.querySelectorAll('img[data-src]')) await mark(i, i.dataset.src);
  };
  async function mark(img, name) { let n = name; try { n = decodeURIComponent(name); } catch {} img.dataset.src = name; const u = await mediaUrl(n) || await mediaUrl(name); if (u) img.src = u; else img.alt = `[Bild fehlt noch: ${n}]`; }
  async function addImages(files) {
    area.focus();
    for (const f of files) try { const n = await importImage(f), i = h('img'); await mark(i, n); const s = getSelection(); const r = s.rangeCount && area.contains(s.anchorNode) ? s.getRangeAt(0) : null; if (r) { r.deleteContents(); r.insertNode(i); r.collapse(false); } else area.append(i); } catch (e) { toast(e.message); }
  }
  area.addEventListener('paste', e => {
    const imgs = imagesOf(e.clipboardData), t = e.clipboardData.getData('text/html');
    e.preventDefault();
    if (imgs.length && !stripHtml(t).replace('[Bild]', '').trim()) return addImages(imgs);
    if (!t) return document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    const d = new DOMParser().parseFromString(cleanHtml(t), 'text/html'); // fremde Formatierung entfernen
    d.querySelectorAll('*').forEach(x => [...x.attributes].forEach(a => { if (!(a.name === 'src' && /^https?:/.test(a.value)) && a.name !== 'href') x.removeAttribute(a.name); }));
    d.querySelectorAll('img:not([src])').forEach(x => x.remove()); d.querySelectorAll('span,font').forEach(x => x.replaceWith(...x.childNodes));
    document.execCommand('insertHTML', false, d.body.innerHTML);
  });
  area.addEventListener('dragover', e => e.preventDefault());
  area.addEventListener('drop', e => { const f = imagesOf(e.dataTransfer); if (f.length) { e.preventDefault(); addImages(f); } });
  const cmd = (c, name, glyph) => h('button', { type: 'button', 'aria-label': name, title: name, onpointerdown: e => e.preventDefault(), onclick: () => { area.focus(); document.execCommand(c); } }, glyph);
  const el = h('div.field', h('div.fhead', h('span', { id }, label), h('div.tools', cmd('bold', 'Fett', h('b', 'F')), cmd('italic', 'Kursiv', h('i', 'K')), cmd('insertUnorderedList', 'Liste', icon('bullets')),
    h('button', { type: 'button', 'aria-label': 'Bild einfügen', title: 'Bild einfügen', onclick: async () => addImages(await pickFile('image/*', true)) }, icon('image')))), area);
  load(html);
  return { el, area, clear: () => { area.innerHTML = ''; }, get value() {
    const c = area.cloneNode(true); c.querySelectorAll('[data-src]').forEach(i => { i.setAttribute('src', i.dataset.src); i.removeAttribute('data-src'); if (i.alt?.startsWith('[Bild fehlt')) i.removeAttribute('alt'); });
    const v = c.innerHTML.replace(/^(<div><br><\/div>|<br>)+|(<div><br><\/div>|<br>)+$/g, ''); return stripHtml(v) ? v : '';
  } };
}
export function deckInput(value) {
  const names = [...new Set(all('decks').map(d => d.name))].sort((a, b) => a.localeCompare(b, 'de'));
  const own = h('input', { placeholder: 'Name des neuen Decks', 'aria-label': 'Name des neuen Decks', hidden: names.length > 0, autocomplete: 'off' });
  const sel = h('select', { 'aria-label': 'Deck', hidden: !names.length, onchange: () => { own.hidden = sel.value !== '+'; if (!own.hidden) own.focus(); } }, names.map(n => h('option', { value: n, selected: n === value }, n.replaceAll('::', ' › '))), h('option', { value: '+' }, 'Neues Deck …'));
  return { el: h('div.deckin', sel, own), get name() { return names.length && sel.value !== '+' ? sel.value : own.value.trim() || 'Allgemein'; } };
}
async function store(note, deckName, oldDid) {
  const deck = deckName ? await ensureDeck(deckName) : { id: oldDid };
  note.id ??= newId(); note.guid ??= newGuid();
  const cards = all('cards').filter(c => c.nid === note.id), { add, drop } = syncCards(note, deck.id, cards);
  const moved = deckName ? cards.filter(c => c.did !== deck.id && !drop.includes(c.id)).map(c => ({ ...c, did: deck.id })) : [];
  if (drop.length) await remove({ cards: drop });
  await save({ notes: [note], cards: [...add, ...moved] });
  return add.length;
}

// --- Seite „Neue Karte“ ---
let mode = 'text';
export function createView() {
  const host = h('section.create.page');
  const draw = () => {
    const deck = deckInput(get('prefs', 'lastDeck')?.value);
    const remember = () => setPref('lastDeck', deck.name);
    const tabs = segmented('Art der Karte', [['text', 'Frage und Antwort'], ['bild', 'Bild abdecken'], ['liste', 'Ganze Liste']], mode, v => { mode = v; draw(); });
    host.replaceChildren(h('h1', 'Neue Karte'), tabs, h('div.fieldrow', h('label', 'Deck'), deck.el), { text, bild, liste }[mode](deck, remember));
  };
  function text(deck, remember) {
    const a = richField('Vorderseite', ''), b = richField('Rückseite', '', true);
    const both = h('input', { type: 'checkbox', checked: pref('bothWays', false), onchange: () => setPref('bothWays', both.checked) });
    const go = async () => {
      if (!a.value) { toast('Die Vorderseite ist noch leer.'); return a.area.focus(); }
      if (!b.value) { toast('Die Rückseite ist noch leer.'); return b.area.focus(); }
      const n = await store({ ntid: both.checked ? REVERSED : BASIC, fields: [a.value, b.value], tags: '' }, deck.name); await remember();
      a.clear(); b.clear(); a.area.focus(); toast(n > 1 ? `${n} Karten gespeichert` : 'Karte gespeichert');
    };
    return h('div', { onkeydown: e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } } }, a.el, b.el,
      h('label.check', both, h('span', 'Auch umgekehrt abfragen', h('small', 'Legt eine zweite Karte an: Rückseite zeigt, Vorderseite gesucht.'))),
      h('div.row.end', h('span.hint.keys', 'Strg + Enter speichert'), h('button.btn.main', { onclick: go }, 'Karte speichern')));
  }
  function bild(deck, remember) {
    const box = h('div');
    const start = async f => { try { const name = await importImage(f); box.replaceChildren(occlusionEditor(name, null, async (note, n) => { await store(note, deck.name); await remember(); toast(`${plural(n, 'Karte', 'Karten')} gespeichert`); draw(); })); } catch (e) { toast(e.message); } };
    const drop = h('button.drop', { onclick: async () => { const [f] = await pickFile('image/*'); if (f) start(f); }, ondragover: e => e.preventDefault(), ondrop: e => { e.preventDefault(); const [f] = imagesOf(e.dataTransfer); if (f) start(f); }, onpaste: e => { const [f] = imagesOf(e.clipboardData); if (f) start(f); } },
      icon('image'), h('b', 'Bild auswählen'), h('span', 'oder hierher ziehen oder mit Strg + V einfügen'));
    box.append(drop, h('p.hint', 'Gut für Anatomie: Du deckst Beschriftungen ab, und jede verdeckte Stelle wird eine eigene Karte.'));
    setTimeout(() => drop.isConnected && drop.focus());
    return box;
  }
  function liste(deck, remember) {
    const area = h('textarea', { rows: 9, id: 'bulk', placeholder: 'Tibia; Schienbein, der kräftigere der beiden Unterschenkelknochen\nFibula; Wadenbein, der dünnere Knochen außen' });
    const prev = h('div.preview'), btn = h('button.btn.main', { onclick: go }, 'Karten speichern');
    let rows = [];
    const read = () => { const r = parseList(area.value); rows = r.rows; btn.disabled = !rows.length; btn.textContent = rows.length ? `${plural(rows.length, 'Karte', 'Karten')} speichern` : 'Karten speichern';
      prev.replaceChildren(...rows.slice(0, 4).map(([a, b]) => h('div', h('b', a), h('span', b))), ...(rows.length > 4 ? [h('p.hint', `und ${rows.length - 4} weitere`)] : []), ...(r.bad.length ? [h('p.warn', `${plural(r.bad.length, 'Zeile hat', 'Zeilen haben')} kein Trennzeichen und ${r.bad.length === 1 ? 'wird' : 'werden'} übersprungen: „${r.bad[0].slice(0, 60)}“`)] : [])); };
    async function go() {
      const d = await ensureDeck(deck.name), notes = rows.map(([a, b]) => ({ id: newId(), guid: newGuid(), ntid: BASIC, fields: [escapeHtml(a), escapeHtml(b)], tags: '' }));
      await save({ notes, cards: notes.flatMap(n => syncCards(n, d.id, []).add) }); await remember(); toast(`${plural(notes.length, 'Karte', 'Karten')} gespeichert`); area.value = ''; read();
    }
    area.oninput = read; read();
    return h('div', h('label', { htmlFor: 'bulk' }, 'Eine Karte pro Zeile. Trenne Vorder- und Rückseite mit Strichpunkt, Tabulator oder „ – “.'), area, prev, h('div.row.end', btn));
  }
  draw();
  return host;
}
export function parseList(text) {
  const rows = [], bad = [];
  for (const line of text.split(/\r?\n/).map(l => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean)) {
    const m = line.match(/^(.+?)(?:\t+|\s*;\s*|\s+[–—-]\s+)(.+)$/); m ? rows.push([m[1].trim(), m[2].trim()]) : bad.push(line);
  }
  return { rows, bad };
}

// --- Bestehende Notiz bearbeiten ---
export const editNote = (note, did) => new Promise(ok => {
  const nt = get('notetypes', note.ntid), io = isOcclusion(nt, note), deckName = get('decks', did)?.name;
  const d = sheet('Karte bearbeiten', close => {
    const deck = deckInput(deckName);
    const fin = async n => { await store({ ...note, ...n }, deck.name === deckName ? null : deck.name, did); close(); toast('Änderungen gespeichert'); };
    const del = h('button.btn.danger', { onclick: async () => {
      const cards = all('cards').filter(c => c.nid === note.id);
      if (!await ask('Karte löschen?', cards.length > 1 ? `Dazu gehören ${cards.length} Karten. Sie werden samt Lernstand gelöscht.` : 'Die Karte wird samt Lernstand gelöscht.', 'Löschen')) return;
      await remove({ cards: cards.map(c => c.id), notes: [note.id] }); close(); toast('Gelöscht');
    } }, 'Löschen');
    const top = h('div.fieldrow', h('label', 'Deck'), deck.el);
    const src = io && note.fields[1]?.match(/src=["']?([^"'>]+)/)?.[1];
    if (src) { let n = src; try { n = decodeURIComponent(src); } catch {} return [top, occlusionEditor(n, note, fin, del)]; }
    const fs = nt.fields.map((name, i) => richField(name, note.fields[i] || '', i > 0));
    return [top, fs.map(f => f.el), h('div.row.end', del, h('span.grow'), h('button.btn.main', { onclick: () => fin({ fields: fs.map(f => f.value) }) }, 'Änderungen speichern'))];
  });
  d.dataset.keep = 1; d.addEventListener('close', () => ok());
});

// --- Bild abdecken ---
function occlusionEditor(name, note, onsave, del) {
  const old = note ? parseShapes(note.fields[0]) : [];
  // Formen, die wir nicht zeichnen (Vielecke, Text), unverändert behalten
  const rawAll = note ? note.fields[0].match(/\{\{c\d+::image-occlusion:[^}]*\}\}/g) || [] : [];
  const keep = old.map((s, i) => ({ ord: s.ord, raw: rawAll[i], type: s.type, angle: s.angle })).filter(s => s.type !== 'rect' || s.angle);
  let shapes = old.filter(s => s.type === 'rect' && !s.angle), sel = null, hideAll = note ? old.some(s => s.hideAll) : pref('hideAll', true);
  const img = h('img', { alt: 'Bild zum Abdecken', draggable: false }), layer = h('div.layer'), wrap = h('div.occ', img, layer);
  mediaUrl(name).then(u => { if (u) img.src = u; else toast('Das Bild ist auf diesem Gerät noch nicht geladen.'); });
  const head = richField('Frage oder Überschrift (optional)', note?.fields[2] || ''), extra = richField('Zusatz auf der Rückseite (optional)', note?.fields[3] || '');
  const btn = h('button.btn.main', { onclick: go }), rm = h('button.btn', { onclick: () => { shapes = shapes.filter(s => s !== sel); sel = null; draw(); } }, 'Abdeckung entfernen');
  const at = e => { const r = layer.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  function draw() {
    layer.replaceChildren(...shapes.map((s, i) => h('div.mask' + (s === sel ? '.sel' : ''), { style: { left: s.left * 100 + '%', top: s.top * 100 + '%', width: s.width * 100 + '%', height: s.height * 100 + '%' } }, s === sel && h('i'))));
    [...layer.children].forEach((e, i) => { e._s = shapes[i]; });
    const n = new Set([...shapes, ...keep].map(s => s.ord)).size; btn.disabled = !n; rm.hidden = !sel;
    btn.textContent = note ? 'Änderungen speichern' : n ? `${plural(n, 'Karte', 'Karten')} speichern` : 'Karten speichern';
  }
  layer.onpointerdown = e => {
    e.preventDefault(); layer.setPointerCapture(e.pointerId);
    const [x0, y0] = at(e), hit = e.target.closest('.mask')?._s, resize = e.target.tagName === 'I';
    let s = hit;
    if (!s) { s = { ord: Math.max(-1, ...shapes.map(x => x.ord), ...keep.map(x => x.ord)) + 1, left: x0, top: y0, width: 0, height: 0 }; shapes.push(s); }
    sel = s; const o = { ...s }; draw();
    layer.onpointermove = m => {
      const [x, y] = at(m);
      if (!hit) Object.assign(s, { left: Math.min(x0, x), top: Math.min(y0, y), width: Math.abs(x - x0), height: Math.abs(y - y0) });
      else if (resize) Object.assign(s, { width: Math.max(.01, Math.min(1 - o.left, o.width + x - x0)), height: Math.max(.01, Math.min(1 - o.top, o.height + y - y0)) });
      else Object.assign(s, { left: Math.min(1 - o.width, Math.max(0, o.left + x - x0)), top: Math.min(1 - o.height, Math.max(0, o.top + y - y0)) });
      draw();
    };
    layer.onpointerup = layer.onpointercancel = () => { layer.onpointermove = layer.onpointerup = layer.onpointercancel = null; if (s.width < .012 || s.height < .012) { shapes = shapes.filter(q => q !== s); sel = null; } draw(); };
  };
  async function go() {
    const list = [...shapes.map(s => ({ ...s, hideAll })), ...keep].sort((a, b) => a.ord - b.ord);
    const n = note ? { fields: [...note.fields] } : { ntid: OCCLUSION, tags: '', fields: ['', `<img src="${name}">`, '', '', ''] };
    n.fields[0] = shapesToField(list); n.fields[2] = head.value; n.fields[3] = extra.value;
    await onsave(n, new Set(list.map(s => s.ord)).size);
  }
  draw();
  return h('div', h('p.hint', 'Ziehe Rechtecke über die Stellen, die du wissen willst. Tippe ein Rechteck an, um es zu verschieben oder zu ändern.'), h('div.occbox', wrap), h('div.row', rm),
    h('div.fieldrow', h('span', 'Beim Lernen'), segmented('Verdecken' + newId(), [[true, 'alle Stellen verdecken'], [false, 'nur die gefragte']], hideAll, v => { hideAll = v; setPref('hideAll', v); })),
    head.el, extra.el, h('div.row.end', del, h('span.grow'), btn));
}

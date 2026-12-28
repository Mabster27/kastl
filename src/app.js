// Startpunkt: Navigation, Startseite, Kartenliste, Einstellungen.
import * as store from './store.js';
import { all, get, save, remove, pref, setPref, onChange, deckIds, kv } from './store.js';
import { counts, queue, today, newLeft } from './scheduler.js';
import { readPackage, importPackage, exportPackage } from './anki.js';
import { study } from './study.js';
import { createView, editNote } from './editor.js';
import { html } from './cardview.js';
import { sync, status, onStatus } from './sync.js';
import { login, finishLogin, disconnect, providers, redirect } from './cloud.js';
import { loadSample } from './sample.js';
import { h, icon, toast, sheet, ask, prompt, segmented, pickFile } from './ui.js';
import { plural, stripHtml, span, dayStart, DAY } from './util.js';

const DEMO = !!globalThis.KASTL_DEMO; // Vorschau ohne Cloud und Datei-Export
const main = h('main'), nav = h('nav', { 'aria-label': 'Hauptbereiche' });
let view = 'home', studying = false;
const TABS = [['home', 'Lernen', 'box'], ['create', 'Neue Karte', 'plus'], ['browse', 'Karten', 'list'], ['settings', 'Einstellungen', 'gear']];

export function go(v, arg) {
  view = v; studying = v === 'study';
  document.body.classList.toggle('studying', studying);
  main.replaceChildren({ home, create: createView, browse, settings, study: () => study(arg, () => { go('home'); autoSync(500); }) }[v](arg));
  nav.replaceChildren(...TABS.map(([id, label, ic]) => h('button', { onclick: () => go(id), 'aria-current': id === v ? 'page' : null }, icon(ic), h('span', label))), h('div.syncslot'));
  drawSync(); scrollTo(0, 0);
}

// --- Startseite: der Karteikasten ---
const expanded = new Set();
function home() {
  const c = counts(), left = newLeft(), decks = new Map();
  for (const d of all('decks')) { // gleichnamige Decks (auf zwei Geräten angelegt) zusammenfassen
    const e = c.get(d.id) || { due: 0, fresh: 0, total: 0 }, x = decks.get(d.name);
    if (x) for (const k in e) x[k] += e[k]; else decks.set(d.name, { ...e, deck: d, name: d.name });
  }
  for (const n of [...decks.keys()]) { const p = n.split('::').slice(0, -1).join('::'); if (p && !decks.has(p)) decks.set(p, { due: 0, fresh: 0, total: 0, deck: { name: p, color: 0, ghost: true }, name: p }); }
  const list = [...decks.values()].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  if (!list.length) return welcome();
  const sum = d => list.filter(x => x.name === d.name || x.name.startsWith(d.name + '::')).reduce((s, x) => ({ due: s.due + x.due, fresh: s.fresh + x.fresh, total: s.total + x.total }), { due: 0, fresh: 0, total: 0 });
  const line = s => { const f = Math.min(s.fresh, left); return s.due || f ? [s.due > 0 && h('b', `${s.due.toLocaleString('de-AT')} fällig`), f > 0 && h('span', `${f} neu`)] : [h('span', s.total ? 'heute erledigt' : 'noch leer')]; };
  const more = d => h('button.round', { onclick: e => { e.stopPropagation(); deckMenu(d.deck, sum(d)); }, 'aria-label': `${d.name}: weitere Aktionen` }, icon('more'));
  const tops = list.filter(d => !d.name.includes('::'));
  const dividers = tops.map((d, i) => {
    const kids = list.filter(x => x.name.startsWith(d.name + '::')), openKids = expanded.has(d.name);
    return h(`div.divider.c${d.deck.color % 6}`, { style: { '--slot': i % 3 } },
      h('button.tab', { onclick: () => go('study', d.deck) }, d.name),
      h('div.leaf', h('button.hit', { onclick: () => go('study', d.deck), 'aria-label': `${d.name} lernen` }, line(sum(d))),
        kids.length > 0 && h('button.kidsbtn', { 'aria-expanded': String(openKids), onclick: () => { openKids ? expanded.delete(d.name) : expanded.add(d.name); refresh(); } }, plural(kids.length, 'Unterdeck', 'Unterdecks'), icon('open')), more(d)),
      openKids && h('div.kids', kids.map(k => h('div.kid', { style: { '--depth': k.name.split('::').length - 2 } }, h('button.hit', { onclick: () => go('study', k.deck) }, h('strong', k.name.split('::').at(-1)), line(sum(k))), more(k)))));
  });
  const q = queue(null), n = q.learn.length + q.review.length + q.fresh.length + q.later.length, t = today();
  return h('section.home', h('div.kasten', h('div.files', dividers),
    h('div.front', h('div.plate', h('strong', n ? `${plural(n, 'Karte', 'Karten')} für heute` : 'Alles erledigt'), h('span', t.done ? `${plural(t.done, 'Antwort', 'Antworten')} heute schon gegeben` : n ? `etwa ${Math.max(1, Math.round(n * 0.2))} Minuten` : 'Morgen geht es weiter')),
      n > 0 ? h('button.btn.main.big', { onclick: () => go('study', null) }, 'Alles lernen') : h('button.btn.big', { onclick: () => go('create') }, 'Neue Karte'))));
}
function welcome() {
  return h('section.home', h('div.kasten.empty', h('div.files', ['', '', ''].map((_, i) => h(`div.divider.c${[0, 1, 2][i]}`, { style: { '--slot': i } }, h('div.tab'), h('div.leaf')))),
    h('div.front', h('div.plate', h('strong', 'Dein Kasten ist noch leer'), h('span', 'Hol deine Decks aus Anki oder leg los.')),
      h('div.stack', h('button.btn.main.big', { onclick: importFlow }, 'Anki-Datei importieren'), h('button.btn.big', { onclick: () => go('create') }, 'Erste Karte anlegen'), h('button.quiet', { onclick: async () => { await loadSample(); go('home'); } }, 'Mit Beispielkarten ausprobieren')))));
}
function deckMenu(d, s) {
  const short = d.name.split('::').at(-1), ids = deckIds(d);
  sheet(short, close => {
    const act = (label, f, cls = '') => h('button.item' + cls, { onclick: () => { close(); f(); } }, label);
    return [h('p.hint', `${plural(s.total, 'Karte', 'Karten')}, davon ${s.fresh} noch nie gelernt`),
      !d.ghost && !d.name.includes('::') && h('div.swatches', [0, 1, 2, 3, 4, 5].map(i => h(`button.sw.c${i}`, { 'aria-label': `Farbe ${i + 1}`, 'aria-pressed': String(i === d.color), onclick: () => { save({ decks: [{ ...d, color: i }] }); close(); } }))),
      act('Karten ansehen', () => { filter = { text: '', deck: d.name }; go('browse'); }),
      act('Umbenennen', async () => { const n = await prompt('Deck umbenennen', 'Name (Unterdeck mit :: abtrennen)', d.name, 'Umbenennen'); if (!n || n === d.name) return; if (store.deckByName(n)) return toast('Ein Deck mit diesem Namen gibt es schon.'); await save({ decks: all('decks').filter(x => ids.has(x.id)).map(x => ({ ...x, name: n + x.name.slice(d.name.length) })) }); }),
      !DEMO && act('Für Anki exportieren', () => exportFlow(ids, short)),
      act('Löschen', async () => { if (!await ask(`„${short}“ löschen?`, `${plural(s.total, 'Karte wird', 'Karten werden')} samt Lernstand gelöscht, auf allen deinen Geräten.`, 'Löschen')) return; const cs = all('cards').filter(c => ids.has(c.did)), dead = new Set(cs.map(c => c.id)), nids = new Set(cs.map(c => c.nid)); for (const c of all('cards')) if (!dead.has(c.id)) nids.delete(c.nid); await remove({ cards: [...dead], notes: [...nids], decks: [...ids] }); toast('Deck gelöscht'); }, '.bad')];
  }, '.small');
}

// --- Import und Export ---
async function importFlow() { const files = await pickFile('.apkg,.colpkg,application/octet-stream,application/zip'); if (files[0]) importFile(files[0]); }
async function importFile(file) {
  const msg = h('p', 'Datei wird gelesen'); let closeIt;
  const d = sheet('Import aus Anki', close => { closeIt = close; return [msg, h('progress')]; }, '.small'); d.dataset.keep = 1;
  await new Promise(r => setTimeout(r, 60));
  try {
    const say = t => { msg.textContent = t; }, pkg = await readPackage(new Uint8Array(await file.arrayBuffer()), say), s = await importPackage(pkg, say);
    d.querySelector('.body').replaceChildren(h('p', s.cards ? `${plural(s.cards, 'Karte ist', 'Karten sind')} jetzt in deinem Kasten.` : 'Alle Karten aus dieser Datei hattest du schon.'),
      h('ul', s.learned > 0 && h('li', `${plural(s.learned, 'Karte', 'Karten')} mit Lernstand übernommen`), s.updated > 0 && h('li', `${plural(s.updated, 'vorhandene Notiz', 'vorhandene Notizen')} aktualisiert`), s.media > 0 && h('li', `${plural(s.media, 'Bild oder Ton', 'Bilder und Töne')}`), s.cards > 0 && !s.learned && h('li', 'Ohne Lernstand. Falls das nicht stimmt: Beim Export in Anki „Lernplaninformationen einbeziehen“ ankreuzen.')),
      h('div.row.end', h('button.btn.main', { onclick: () => { closeIt(); go('home'); } }, 'Zum Kasten')));
    navigator.storage?.persist?.().catch(() => {});
  } catch (e) { console.error(e); d.querySelector('.body').replaceChildren(h('p', e.message || 'Der Import ist fehlgeschlagen.'), h('div.row.end', h('button.btn.main', { onclick: () => closeIt() }, 'Schließen'))); }
}
async function exportFlow(ids, name) {
  try {
    const bytes = await exportPackage(ids), fn = name.replace(/[^\p{L}\d _-]/gu, '') + '.apkg', file = new File([bytes], fn, { type: 'application/octet-stream' });
    if (/iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) { sheet('Export ist fertig', close => h('div.row.end', h('button.btn.main', { onclick: () => navigator.share({ files: [file] }).then(close, () => {}) }, 'Sichern oder teilen')), '.small'); return; }
    const a = h('a', { href: URL.createObjectURL(file), download: fn }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast(`${fn} gespeichert`);
  } catch (e) { console.error(e); toast('Export fehlgeschlagen: ' + e.message); }
}

// --- Kartenliste ---
let filter = { text: '', deck: '' };
function browse() {
  const out = h('div.rows'), info = h('p.hint'); let max = 80;
  const names = [...new Set(all('decks').map(d => d.name))].sort((a, b) => a.localeCompare(b, 'de'));
  const inp = h('input', { type: 'search', placeholder: 'Suchen', 'aria-label': 'Karten durchsuchen', value: filter.text, oninput: () => { filter.text = inp.value; max = 80; draw(); } });
  const sel = h('select', { 'aria-label': 'Deck', onchange: () => { filter.deck = sel.value; max = 80; draw(); } }, h('option', { value: '' }, 'Alle Decks'), names.map(n => h('option', { value: n, selected: n === filter.deck }, n.replaceAll('::', ' › '))));
  const state = c => c.susp ? 'ausgesetzt' : c.state === 0 ? 'neu' : c.due < Date.now() ? 'fällig' : `in ${span(Math.max(DAY, c.due - dayStart()))}`;
  function draw() {
    const ids = filter.deck ? deckIds({ name: filter.deck }) : null, words = filter.text.toLowerCase().split(/\s+/).filter(Boolean), hay = new Map();
    const text = n => { if (!hay.has(n.id)) hay.set(n.id, (stripHtml(n.fields.join(' ')) + ' ' + n.tags).toLowerCase()); return hay.get(n.id); };
    const hits = all('cards').filter(c => { if (ids && !ids.has(c.did)) return false; const n = get('notes', c.nid); return n && words.every(w => text(n).includes(w)); }).sort((a, b) => b.nid - a.nid || a.ord - b.ord);
    info.textContent = hits.length ? plural(hits.length, 'Karte', 'Karten') : words.length ? 'Keine Karte enthält diese Wörter.' : 'Hier sind noch keine Karten.';
    out.replaceChildren(...hits.slice(0, max).map(c => {
      const n = get('notes', c.nid); let q = ''; try { q = stripHtml(html(c, false).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')); } catch {}
      if (/::image-occlusion:/.test(n.fields[0])) q = (stripHtml(n.fields[2] || '') || 'Bild') + `, Stelle ${c.ord + 1}`;
      return h('div.cardrow', h('button.hit', { onclick: async () => { await editNote(n, c.did); draw(); } }, h('strong', q.slice(0, 140) || 'Ohne Text'), h('span', get('decks', c.did)?.name.replaceAll('::', ' › ') || '')), h('span.when', state(c)), c.susp ? h('button.quiet', { onclick: async () => { await save({ cards: [{ ...c, susp: 0 }] }); draw(); } }, 'Wieder abfragen') : null);
    }), ...(hits.length > max ? [h('button.btn', { onclick: () => { max += 200; draw(); } }, 'Mehr anzeigen')] : []));
  }
  draw();
  return h('section.page.browse', h('h1', 'Karten'), h('div.searchrow', inp, sel), info, out);
}

// --- Einstellungen: bewusst wenige ---
function settings() {
  const per = pref('newPerDay', 15), num = h('output', String(per));
  const slider = h('input', { type: 'range', min: 0, max: 60, step: 5, value: per, id: 'perday', oninput: () => { num.textContent = slider.value; }, onchange: () => setPref('newPerDay', +slider.value) });
  const hint = { ruhig: 'Weniger Wiederholungen, du behältst etwa 85 %.', normal: 'Guter Mittelweg, du behältst etwa 90 %.', intensiv: 'Deutlich mehr Wiederholungen, du behältst etwa 95 %.' }, ph = h('p.hint', hint[pref('pace', 'normal')]);
  const theme = localTheme();
  const cloudBox = h('div.cloudbox');
  const drawCloud = async () => {
    const c = await kv.get('cloud');
    if (c) return cloudBox.replaceChildren(h('p', `Verbunden mit ${providers[c.name].label}. `, h('span', syncText())), h('div.row', h('button.btn.main', { onclick: () => status.state === 'login' ? login(c.name) : doSync() }, status.state === 'login' ? 'Neu anmelden' : 'Jetzt abgleichen'), h('button.btn', { onclick: async () => { if (await ask('Verbindung trennen?', 'Deine Karten bleiben auf diesem Gerät und in der Cloud. Sie werden nur nicht mehr abgeglichen.', 'Trennen', false)) { await disconnect(); await sync(); drawCloud(); } } }, 'Trennen')));
    const ready = Object.entries(providers).filter(([, p]) => p.id());
    cloudBox.replaceChildren(...[h('p', 'Verbinde jedes Gerät einmal mit derselben Cloud. Danach gleicht Kastl von selbst ab.'), ready.length ? h('div.row', ready.map(([k, p]) => h('button.btn.main', { onclick: () => login(k) }, `Mit ${p.label} verbinden`))) : h('p.warn', 'Noch nicht eingerichtet: In der Datei config.js fehlt der Schlüssel für Dropbox oder OneDrive. Die ANLEITUNG.md erklärt es Schritt für Schritt.'), ready.length ? null : h('p.hint', 'Adresse dieser App für die Einrichtung: ', h('b', { style: { 'user-select': 'all', 'overflow-wrap': 'anywhere' } }, redirect()))].filter(Boolean));
  };
  if (!DEMO) { drawCloud(); cloudBox._draw = drawCloud; }
  return h('section.page.settings', h('h1', 'Einstellungen'),
    h('div.set', h('h2', 'Lernen'), h('label', { htmlFor: 'perday' }, 'Neue Karten pro Tag ', num), slider, h('div.lab', 'Wie gründlich?'), segmented('pace', [['ruhig', 'Ruhig'], ['normal', 'Normal'], ['intensiv', 'Intensiv']], pref('pace', 'normal'), v => { setPref('pace', v); ph.textContent = hint[v]; }), ph),
    h('div.set', h('h2', 'Darstellung'), segmented('theme', [['', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']], theme, v => { try { localStorage.setItem('kastl-theme', v); } catch {} applyTheme(v); })),
    h('div.set', h('h2', 'Geräte abgleichen'), DEMO ? h('p', 'In dieser Vorschau gibt es keinen Abgleich. Er läuft in deiner eigenen Installation.') : cloudBox),
    h('div.set', h('h2', 'Anki'), h('div.row', h('button.btn', { onclick: importFlow }, 'Anki-Datei importieren'), !DEMO && h('button.btn', { onclick: () => exportFlow(null, 'Kastl Sicherung') }, 'Alles exportieren')), h('p.hint', DEMO ? 'Importierte Karten bleiben nur in diesem Browser.' : 'Der Export ist zugleich deine Sicherung: Anki und Kastl können ihn wieder einlesen.')));
}
const localTheme = () => { try { return localStorage.getItem('kastl-theme') || ''; } catch { return ''; } };
function applyTheme(v) { if (v) document.documentElement.dataset.theme = v; else if (!DEMO) delete document.documentElement.dataset.theme; }

// --- Abgleich ---
function syncText() { const s = status; return { off: '', busy: s.text + ' …', ok: 'Abgeglichen um ' + new Date(s.at).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }), offline: 'Offline. Abgleich folgt, sobald du wieder Netz hast.', login: 'Bitte einmal neu anmelden.', error: s.text }[s.state]; }
function drawSync() {
  const slot = nav.querySelector('.syncslot'); if (!slot) return;
  slot.replaceChildren(...(status.state === 'off' ? [] : [h('button.sync.' + status.state, { onclick: () => status.state === 'login' ? login(status.provider) : doSync(), title: syncText(), 'aria-label': syncText() }, icon('cloud'), h('span', { login: 'Neu anmelden', error: 'Abgleich fehlgeschlagen', offline: 'Offline', busy: 'Gleiche ab', ok: 'Abgeglichen' }[status.state]))]));
  document.querySelector('.cloudbox')?._draw?.();
}
const doSync = () => sync(n => { if (!studying && !document.querySelector('dialog[open]') && view !== 'create') refresh(); });
let timer; const autoSync = (ms = 20000) => { if (DEMO) return; clearTimeout(timer); timer = setTimeout(doSync, ms); };
let queued; function refresh() { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { if (view === 'home') { main.replaceChildren(home()); } else if (view === 'browse' && !document.activeElement?.matches('input')) go('browse'); }); }

async function boot() {
  applyTheme(localTheme()); document.body.append(nav, main);
  try { await store.open(); } catch (e) { console.error(e); main.append(h('section.page', h('h1', 'Kastl kann hier nichts speichern'), h('p', 'Der Browser sperrt den lokalen Speicher. Öffne Kastl in einem normalen Fenster, nicht im privaten Modus.'))); return; }
  let msg; try { const p = DEMO ? null : await finishLogin(); if (p) { await kv.set('syncedVersion', -1); msg = `Mit ${providers[p].label} verbunden`; navigator.storage?.persist?.().catch(() => {}); } } catch (e) { msg = e.message; }
  if (DEMO && !all('decks').length && !await kv.get('seeded')) { await loadSample(); await kv.set('seeded', 1); }
  go('home'); if (msg) toast(msg);
  onChange(() => { if (view === 'home') refresh(); if (!studying) autoSync(); }); onStatus(drawSync);
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { const f = [...e.dataTransfer.files].find(f => /\.(apkg|colpkg)$/i.test(f.name)); if (f) { e.preventDefault(); importFile(f); } });
  if (DEMO) return;
  doSync(); addEventListener('online', doSync);
  let day = dayStart();
  document.addEventListener('visibilitychange', () => { doSync(); if (!document.hidden && day !== dayStart()) { day = dayStart(); refresh(); } });
  if ('serviceWorker' in navigator) {
    const had = navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(console.error);
    navigator.serviceWorker.addEventListener('controllerchange', () => had && toast('Neue Version ist da', 'Neu laden', () => location.reload()));
  }
}
export const ready = boot();

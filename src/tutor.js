// „Frag Claude“: kopiert Karte und Frage, öffnet Claude und übernimmt die Antwort in die Karte.
// Bewusst ohne API, damit keine Zusatzkosten entstehen.
import { get, save, mediaUrl } from './store.js';
import { html, cleanHtml } from './cardview.js';
import { isOcclusion, parseShapes } from './template.js';
import { h, sheet, toast } from './ui.js';
import { stripHtml, escapeHtml } from './util.js';

const CLAUDE = 'https://claude.ai/new';
const ASKS = ['Erklär mir das einfacher', 'Wie hängt das mit anderen Themen zusammen?', 'Gib mir ein Beispiel aus der Praxis', 'Hilf mir mit einer Eselsbrücke'];
const plain = s => stripHtml(s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''));

export function promptFor(card, note, question, open) {
  const nt = get('notetypes', note.ntid), io = isOcclusion(nt, note), deck = get('decks', card.did)?.name.replaceAll('::', ' › ') || '';
  const lines = ['Ich lerne gerade mit Karteikarten und habe eine Frage zu dieser Karte.', '', `Deck: ${deck}`];
  if (io) {
    lines.push(`Frage: ${plain(note.fields[2] || '') || 'Was ist an der markierten Stelle?'} (Bildkarte, die gefragte Stelle ist rot umrandet)`);
    if (plain(note.fields[3] || '')) lines.push(`Zusatz: ${plain(note.fields[3])}`);
    lines.push('Das Bild füge ich extra ein. Fehlt es, frag bitte danach.');
  } else {
    lines.push(`Vorderseite: ${plain(html(card, false, note))}`);
    const rest = nt.fields.map((n, i) => [n, plain(note.fields[i] || '')]).filter(([, v]) => v);
    lines.push('Ganzer Inhalt der Karte:', ...rest.map(([n, v]) => `- ${n}: ${v}`));
  }
  lines.push('', `Meine Frage: ${question}`, '', 'Erkläre auf Deutsch und verständlich, Fachbegriffe bitte gleich miterklären. Weise mich darauf hin, wenn auf der Karte etwas falsch ist.');
  if (!open) lines.push('Ich habe die Antwort der Karte noch nicht aufgedeckt: Gib mir zuerst nur einen Hinweis und verrate sie nicht. Erst wenn ich danach frage, erklär sie ganz.');
  lines.push((open ? 'Schreib' : 'Schreib dann').concat(' am Ende unter „Für die Karte:“ 2 bis 4 kurze Sätze, die ich als Ergänzung auf die Rückseite übernehmen kann.'));
  return lines.join('\n');
}
/** Einfaches Markdown (Claudes Textformat) in schlichtes HTML umsetzen. */
export function toHtml(text) {
  const m = text.match(/für die karte\s*:?\s*\**\s*:?\s*["“”]?\s*\n?([\s\S]+)$/i), out = [];
  let list = false;
  const inline = s => escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\W)\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '$1');
  for (const raw of (m ? m[1] : text).split(/\r?\n/)) {
    const line = raw.trim(), li = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)/);
    if (!li && list) { out.push('</ul>'); list = false; }
    if (!line || /^-{3,}$/.test(line)) continue;
    if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(li[1])}</li>`); } else out.push(`<div>${inline(line.replace(/^(#+|>)\s*/, ''))}</div>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}
/** In welches Feld kommt die Ergänzung? Bevorzugt eines, das nur auf der Rückseite steht. */
export function extraField(nt, note) {
  if (isOcclusion(nt, note)) return 3;
  const uses = (tpl, f) => [...tpl.matchAll(/\{\{([^{}#^/][^{}]*)\}\}/g)].some(m => m[1].split(':').pop().trim() === f);
  const back = nt.fields.map((f, i) => i).filter(i => nt.templates.some(t => uses(t.a, nt.fields[i])));
  const only = back.filter(i => !nt.templates.some(t => uses(t.q, nt.fields[i])));
  return only.find(i => note.fields[i]) ?? only[0] ?? back.at(-1) ?? nt.fields.length - 1;
}
export async function addExtra(noteId, text) {
  const note = get('notes', noteId), nt = get('notetypes', note.ntid), i = extraField(nt, note), fields = [...note.fields];
  fields[i] = (fields[i] || '') + `<div class="kastl-zusatz">${cleanHtml(toHtml(text))}</div>`;
  await save({ notes: [{ ...note, fields }] });
  return () => save({ notes: [note] });
}
async function picture(card, note) {
  const nt = get('notetypes', note.ntid), io = isOcclusion(nt, note), src = note.fields.join(' ').match(/<img[^>]+src=["']?([^"'>\s]+(?: [^"'>]+)*)/i)?.[1];
  if (!src) return null;
  let name = src; try { name = decodeURIComponent(src); } catch {}
  const url = await mediaUrl(name) || await mediaUrl(src); if (!url) return null;
  const img = new Image(); img.src = url; await img.decode();
  const w = img.naturalWidth || 800, hh = img.naturalHeight || 600, k = Math.min(1, 1600 / Math.max(w, hh)), c = h('canvas', { width: Math.round(w * k), height: Math.round(hh * k) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  if (io) { x.strokeStyle = '#c4122f'; x.lineWidth = Math.max(4, c.width / 150); for (const s of parseShapes(note.fields[0])) if (s.ord === card.ord) x.strokeRect(s.left * c.width, s.top * c.height, (s.width || s.rx * 2) * c.width, (s.height || s.ry * 2) * c.height); }
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Bild')), 'image/png'));
}

/** Öffnet das Fenster; onsaved wird nach dem Übernehmen aufgerufen. */
export function askClaude(card, open, onsaved) {
  const note = get('notes', card.nid), hasImg = /<img/i.test(note.fields.join(' '));
  const own = h('textarea', { id: 'ask', rows: 2, placeholder: 'Oder stell deine eigene Frage' });
  const d = sheet('Frag Claude', close => {
    const box = h('div');
    const send = async q => {
      const text = promptFor(card, note, q, open); let ok = true;
      try { await navigator.clipboard.writeText(text); } catch { ok = false; }
      back(ok ? null : text);
      if (ok && !hasImg) globalThis.open(CLAUDE, '_blank');
    };
    const ask = () => box.replaceChildren(h('div.asks', ASKS.map(q => h('button.btn', { onclick: () => send(q) }, q))), own, h('div.row.end', h('button.btn.main', { onclick: () => own.value.trim() ? send(own.value.trim()) : own.focus() }, 'Frage kopieren')),
      !open && h('p.hint', 'Die Antwort ist noch verdeckt. Claude gibt dir deshalb zuerst nur einen Hinweis.'));
    function back(manual) {
      const area = h('textarea', { id: 'reply', rows: 6, placeholder: 'Antwort von Claude hier einfügen' }), prev = h('div.preview'), add = h('button.btn.main', { onclick: take, disabled: true }, 'In Karte übernehmen');
      const see = () => { const t = area.value.trim(), box = h('div.extra'); add.disabled = !t; if (t) box.innerHTML = cleanHtml(toHtml(t)); prev.replaceChildren(...(t ? [h('p.hint', 'Das kommt auf die Rückseite:'), box] : [])); };
      async function take() { const undo = await addExtra(note.id, area.value.trim()); close(); onsaved(); toast('In die Karte übernommen', 'Rückgängig', async () => { await undo(); onsaved(); }); }
      area.oninput = see;
      box.replaceChildren(...[manual ? h('p', 'Kopieren war nicht möglich. Markiere den Text und kopier ihn selbst:') : h('p', h('b', 'Karte und Frage sind kopiert.'), ' Füge sie in Claude ein.'), manual && h('textarea', { rows: 6, readOnly: true, value: manual }),
        h('div.row', h('a.btn', { href: CLAUDE, target: '_blank', rel: 'noopener' }, 'Claude öffnen'), hasImg && h('button.btn', { onclick: copyImage }, 'Bild kopieren')),
        hasImg && h('p.hint', 'Diese Karte hat ein Bild: Füge zuerst den Text in Claude ein, komm zurück, kopier das Bild und füge es dazu.'),
        h('label', { htmlFor: 'reply', style: { display: 'block', 'margin-top': '1.2rem' } }, 'Antwort in die Karte einbauen (wenn du willst)'), area,
        navigator.clipboard?.readText && h('button.btn', { onclick: async () => { try { area.value = await navigator.clipboard.readText(); see(); } catch { area.focus(); } } }, 'Aus Zwischenablage einfügen'), prev, h('div.row.end', add)].filter(Boolean));
    }
    async function copyImage() {
      try { const p = picture(card, note).then(b => { if (!b) throw new Error('Bild'); return b; }); await navigator.clipboard.write([new ClipboardItem({ 'image/png': p })]); toast('Bild kopiert'); } catch { toast('Das Bild lässt sich hier nicht kopieren. Mach stattdessen einen Screenshot.'); }
    }
    ask(); return box;
  });
  d.dataset.keep = 1;
}

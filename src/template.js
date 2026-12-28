// Setzt Ankis Kartenvorlagen um: {{Feld}}, {{#Feld}}…{{/Feld}}, {{cloze:Feld}} usw.
import { stripHtml } from './util.js';

const filled = v => !!v && (/<(img|audio|video)\b/i.test(v) || stripHtml(v) !== '');

/** Zerlegt Lückentext {{c1::Text::Hinweis}} (auch verschachtelt) in einen Baum. */
function parseCloze(s) {
  const root = { kids: [] }, stack = [root];
  const re = /\{\{c([\d,]+)::|\}\}/g;
  let i = 0, m;
  const text = t => t && stack.at(-1).kids.push(t);
  while ((m = re.exec(s))) {
    text(s.slice(i, m.index));
    if (m[1]) { const n = { ords: m[1].split(',').map(Number), kids: [] }; stack.at(-1).kids.push(n); stack.push(n); }
    else if (stack.length > 1) {
      const n = stack.pop(), last = n.kids.at(-1);
      if (typeof last === 'string' && last.includes('::')) { const k = last.indexOf('::'); n.hint = last.slice(k + 2); n.kids[n.kids.length - 1] = last.slice(0, k); }
    } else text('}}');
    i = re.lastIndex;
  }
  text(s.slice(i));
  return root;
}
export function clozeOrds(s) {
  const out = new Set();
  (function walk(n) { for (const k of n.kids) if (typeof k !== 'string') { k.ords.forEach(o => o > 0 && out.add(o - 1)); walk(k); } })(parseCloze(s));
  return out;
}
function renderCloze(s, ord, answer) {
  const walk = n => n.kids.map(k => {
    if (typeof k === 'string') return k;
    if (!k.ords.includes(ord + 1)) return walk(k);
    return answer ? `<span class="cloze">${walk(k)}</span>` : `<span class="cloze">[${k.hint || '…'}]</span>`;
  }).join('');
  return walk(parseCloze(s));
}

export function render(tpl, fields, ctx) {
  const val = expr => {
    const parts = expr.split(':'), name = parts.pop().trim();
    if (name === 'FrontSide') return ctx.front || '';
    let v = fields[name] ?? ctx.special?.[name];
    if (v === undefined) return '';
    for (const f of parts.reverse().map(p => p.trim())) {
      if (f === 'cloze') v = renderCloze(v, ctx.ord, ctx.answer);
      else if (f === 'text') v = stripHtml(v);
      else if (f === 'hint') v = v && `<details><summary>${name}</summary>${v}</details>`;
      else if (f === 'type') v = ctx.answer ? v : '';
      else if (f === 'furigana') v = v.replace(/ ?([^ >]+?)\[(.+?)\]/g, (_, a, b) => b.startsWith('sound:') ? _ : `<ruby>${a}<rt>${b}</rt></ruby>`);
      else if (f === 'kanji') v = v.replace(/ ?([^ >]+?)\[(.+?)\]/g, '$1');
      else if (f === 'kana') v = v.replace(/ ?([^ >]+?)\[(.+?)\]/g, '$2');
    }
    return v;
  };
  const active = name => /^c\d+$/.test(name) ? ctx.ord + 1 === +name.slice(1) : filled(fields[name] ?? ctx.special?.[name]);
  const re = /\{\{\s*([#^/]?)\s*([^{}]*?)\s*\}\}/g;
  tpl = tpl.replace(/<!--[\s\S]*?-->/g, '');
  const out = []; const stack = [];
  let i = 0, m;
  const on = () => stack.every(s => s.on);
  while ((m = re.exec(tpl))) {
    if (on()) out.push(tpl.slice(i, m.index));
    i = re.lastIndex;
    if (m[1] === '#') stack.push({ on: active(m[2]) });
    else if (m[1] === '^') stack.push({ on: !active(m[2]) });
    else if (m[1] === '/') stack.pop();
    else if (on()) out.push(val(m[2]));
  }
  out.push(tpl.slice(i));
  return out.join('');
}
/** Formen aus Ankis Bildabdeckung lesen. */
export function parseShapes(field) {
  const out = [];
  for (const m of field.matchAll(/\{\{c(\d+)::image-occlusion:(\w+):?([^}]*?)(?:::[^}]*)?\}\}/g)) {
    const p = {};
    for (const kv of m[3].split(':')) { const k = kv.indexOf('='); if (k > 0) p[kv.slice(0, k)] = kv.slice(k + 1); }
    out.push({ ord: m[1] - 1, type: m[2], left: +p.left || 0, top: +p.top || 0, width: +p.width || 0, height: +p.height || 0,
      rx: +p.rx || 0, ry: +p.ry || 0, points: p.points, angle: +p.angle || 0, text: p.text, hideAll: p.oi === '1' });
  }
  return out;
}
const num = x => String(Math.round(x * 10000) / 10000).replace(/^0(?=\.)/, '');
export const shapesToField = shapes => shapes.map(s => s.raw ?? `{{c${s.ord + 1}::image-occlusion:rect:left=${num(s.left)}:top=${num(s.top)}:width=${num(s.width)}:height=${num(s.height)}${s.hideAll ? ':oi=1' : ''}}}`).join('<br>');
export const isOcclusion = (nt, note) => nt.kind === 1 && /::image-occlusion:/.test(note.fields[0] || '');
/** Welche Karten soll diese Notiz haben? Liefert die Nummern. */
export function wantedOrds(nt, note) {
  const f = Object.fromEntries(nt.fields.map((n, i) => [n, note.fields[i] || '']));
  if (nt.kind === 1) {
    const used = new Set([...nt.templates[0].q.matchAll(/\{\{[^{}]*cloze:([^{}:]+)\}\}/g)].map(m => m[1].trim()));
    const out = new Set();
    for (const n of used) for (const o of clozeOrds(f[n] || '')) out.add(o);
    return [...out].sort((a, b) => a - b);
  }
  const empty = Object.fromEntries(nt.fields.map(n => [n, '']));
  const ords = nt.templates.map((t, i) => i).filter(i => {
    const q = nt.templates[i].q, ctx = { ord: i, special: {} };
    const a = render(q, f, ctx);
    return filled(a) && a !== render(q, empty, ctx);
  });
  return ords.length ? ords : [0];
}

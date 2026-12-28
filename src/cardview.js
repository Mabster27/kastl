// Zeigt eine Karte an. Karteninhalte sind fremdes HTML: Sie werden bereinigt
// (keine Skripte) und in einem abgeschotteten Bereich (Shadow DOM) dargestellt.
import DOMPurify from 'dompurify';
import { get, mediaUrl } from './store.js';
import { render, parseShapes, isOcclusion } from './template.js';
import { h } from './ui.js';

// Bildnamen aus der Sammlung merken, bevor der Browser sie vergeblich im Netz sucht
DOMPurify.addHook('afterSanitizeAttributes', e => {
  const src = e.getAttribute?.('src');
  if (src && !/^(https?:|data:|blob:)/i.test(src)) { e.removeAttribute('src'); e.setAttribute('data-src', src); }
});
const clean = (html, frag = true) => DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: frag, FORBID_TAGS: ['script', 'style', 'form', 'iframe', 'object', 'embed', 'link', 'meta', 'canvas'], ADD_ATTR: ['controls'] });
export const cleanHtml = html => clean(html, false);

// Eigene Grundgestaltung; Ankis Standardvorgaben (Arial, schwarz auf weiß) entfallen, eigene Gestaltung der Decks bleibt.
const BASE = `:host{display:block;color:var(--ink);font:1.3rem/1.5 var(--font)}
.card{overflow-wrap:anywhere;text-align:center}
img,video,svg{max-width:100%;max-height:56vh;height:auto;border-radius:6px}
hr{border:0;border-top:2px dashed var(--line);margin:1.4em 0}
.cloze{font-weight:700;color:var(--blue)}ul,ol{text-align:left;display:inline-block;margin:.4em 0;padding-left:1.3em}
details summary{cursor:pointer;color:var(--blue)}audio{width:min(100%,320px)}a{color:var(--blue)}
ul,ol{max-width:100%}.kastl-zusatz{margin-top:1.4rem;padding-top:.9rem;border-top:1px solid var(--line);font-size:.85em;text-align:left}
table{margin:auto;border-collapse:collapse}td,th{border:1px solid var(--line);padding:.25em .5em}
.io{position:relative;display:inline-block;line-height:0;max-width:100%}.io img{max-height:62vh;border-radius:6px}
.io .m{position:absolute;box-sizing:border-box;background:var(--mask);border:1.5px solid var(--ink);border-radius:4px;padding:0;margin:0}
.io .m.e{border-radius:50%}.io .m.active{background:var(--red);border-color:var(--red)}
.io .m.open{background:transparent;border:3px solid var(--red)}
.io svg{position:absolute;inset:0;width:100%;height:100%;max-height:none;border-radius:0;pointer-events:none;overflow:visible}`;
const tame = css => css.replace(/@import[^;]+;/gi, '').replace(/url\(\s*['"]?\s*(https?:)?\/\/[^)]*\)/gi, 'none')
  .replace(/(^|\})(\s*(?:\.card)\s*\{)([^}]*)\}/g, (_, a, sel, body) => a + sel + body
    .replace(/font-family\s*:\s*("?arial"?|liberation sans)[^;]*;?/gi, '').replace(/font-size\s*:\s*20px\s*;?/gi, '')
    .replace(/(^|[;\s])color\s*:\s*(black|#000(000)?)\s*;?/gi, '$1').replace(/background(-color)?\s*:\s*(white|#fff(fff)?)\s*;?/gi, '') + '}');

export function html(card, answer, note = get('notes', card.nid)) {
  const nt = get('notetypes', note.ntid);
  const fields = Object.fromEntries(nt.fields.map((n, i) => [n, note.fields[i] || '']));
  const t = nt.templates[nt.kind === 1 ? 0 : card.ord] || nt.templates[0];
  const deck = get('decks', card.did)?.name || '';
  const ctx = { ord: card.ord, special: { Tags: note.tags || '', Type: nt.name, Deck: deck, Subdeck: deck.split('::').at(-1), Card: t.name, CardFlag: '' } };
  const q = render(t.q, fields, { ...ctx, answer: false });
  return answer ? render(t.a, fields, { ...ctx, answer: true, front: q }) : q;
}
async function hydrate(root) {
  await Promise.all([...root.querySelectorAll('[data-src]')].map(async e => {
    const src = e.getAttribute('data-src');
    let name = src; try { name = decodeURIComponent(src); } catch {}
    const u = await mediaUrl(name) || await mediaUrl(src);
    if (u) e.src = u; else e.replaceWith(h('span', { style: { opacity: .6, 'font-size': '.8em' } }, `[Bild fehlt noch: ${name}]`));
  }));
}
const sounds = s => s.replace(/\[sound:([^\]]+)\]/g, (_, f) => `<audio controls src="${f.replace(/"/g, '&quot;')}"></audio>`);
/** Schwarze Schrift und weiße Flächen, die beim Einfügen aus Word o. Ä. mitkamen, im Dunkelmodus lesbar halten. */
function fixInline(root) {
  for (const e of root.querySelectorAll('[style],[color],[bgcolor]')) {
    if (/^(black|rgb\(0, 0, 0\)|rgb\(\d{1,2}, \d{1,2}, \d{1,2}\))$/.test(e.style.color)) e.style.color = '';
    if (/^(white|rgb\(255, 255, 255\))$/.test(e.style.backgroundColor)) e.style.backgroundColor = '';
    if (/^(#000000|black)$/i.test(e.getAttribute('color') || '')) e.removeAttribute('color');
  }
}
function pct(e, s) { Object.assign(e.style, { left: s.left * 100 + '%', top: s.top * 100 + '%', width: s.width * 100 + '%', height: s.height * 100 + '%', transform: s.angle ? `rotate(${s.angle}deg)` : '' }); if (s.angle) e.style.transformOrigin = '0 0'; }

function occlusion(note, card, answer) {
  const box = h('div.io'), f = note.fields;
  box.append(clean(f[1] || ''));
  const img = box.querySelector('img');
  if (!img) return box;
  const shapes = parseShapes(f[0]);
  const place = () => {
    for (const s of shapes) {
      const active = s.ord === card.ord;
      if (s.type === 'text') continue;
      if (!active && !s.hideAll) continue;
      const cls = active ? (answer ? '.open' : '.active') : '';
      if (s.type === 'polygon' && s.points) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('preserveAspectRatio', 'none');
        const p = document.createElementNS(svg.namespaceURI, 'polygon'); p.setAttribute('points', s.points);
        p.setAttribute('style', active && answer ? 'fill:none;stroke:var(--red);stroke-width:3px;vector-effect:non-scaling-stroke' : `fill:var(${active ? '--red' : '--mask'});stroke:var(--ink);stroke-width:1.5px;vector-effect:non-scaling-stroke`);
        svg.append(p); box.append(svg); continue;
      }
      const m = h((active ? 'div' : 'button') + '.m' + cls + (s.type === 'ellipse' ? '.e' : ''), !active && answer ? { type: 'button', 'aria-label': 'Aufdecken', onclick: () => m.remove() } : {});
      const g = s.type === 'ellipse' && !s.width ? { ...s, width: s.rx * 2, height: s.ry * 2 } : s;
      pct(m, g); box.append(m);
    }
  };
  place();
  return h('div', f[2] && h('div', { style: { 'margin-bottom': '.8em', 'line-height': 1.4 } }, clean(f[2])), box, answer && f[3] && h('div', { style: { 'margin-top': '1em' } }, clean(f[3])));
}

export async function show(el, card, answer, note = get('notes', card.nid)) {
  const root = el.shadowRoot || el.attachShadow({ mode: 'open' });
  const nt = get('notetypes', note.ntid);
  const io = isOcclusion(nt, note);
  const body = h(`div.card.card${card.ord + 1}`);
  body.append(io ? occlusion(note, card, answer) : clean(sounds(html(card, answer, note))));
  // Ergänzungen von Claude nie auf der Frageseite verraten, auf der Antwortseite ganz unten zeigen
  const extra = [...body.querySelectorAll('.kastl-zusatz')]; extra.forEach(e => e.remove());
  if (answer) body.append(...extra);
  await hydrate(body); fixInline(body);
  root.replaceChildren(h('style', BASE), h('style', tame(nt.css)), body);
  if (answer && !io) root.querySelector('#answer')?.scrollIntoView?.({ block: 'nearest' });
}

// Bausteine für die Oberfläche.
/** h('button.gross', { onclick }, 'Text', kind…) erzeugt ein HTML-Element. */
export function h(sel, props, ...kids) {
  if (props instanceof Node || typeof props === 'string' || Array.isArray(props)) { kids.unshift(props); props = null; }
  const [tag, ...cls] = sel.split('.');
  const e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const s in v) e.style.setProperty(s, v[s]);
    else if (k in e && k !== 'list' && !k.startsWith('aria')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
}
const P = {
  learn: 'M4 7h16v13H4zM6 4h12M12 10v7M8.5 13.5h7', box: 'M3 9h18v11H3zM5 9V5h6l1.5 2H19v2M9 14h6', plus: 'M12 5v14M5 12h14', list: 'M4 6h16M4 12h16M4 18h16',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', close: 'M6 6l12 12M18 6L6 18', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', more: 'M5 12h.01M12 12h.01M19 12h.01',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13', open: 'M9 6l6 6-6 6', cloud: 'M7 18a4 4 0 01-.5-7.97A6 6 0 0118 9.5 4.3 4.3 0 0117.5 18z', search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  file: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6', bullets: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', P[name]); s.append(p);
  return s;
}
let toastTimer;
export function toast(text, action, onAction) {
  document.querySelector('.toast')?.remove();
  const t = h('div.toast', { role: 'status' }, h('span', text), action && h('button', { onclick: () => { t.remove(); onAction(); } }, action));
  (document.querySelector('dialog[open]:last-of-type') || document.body).append(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), action ? 7000 : 3500);
}
export function sheet(title, build, cls = '') {
  const d = h('dialog.sheet' + cls, { 'aria-label': title });
  const close = () => d.close();
  d.append(h('header', h('h2', title), h('button.round', { onclick: close, 'aria-label': 'Schließen' }, icon('close'))), h('div.body', build(close)));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('pointerdown', e => { if (e.target === d && !d.dataset.keep) { const r = d.getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) close(); } });
  document.body.append(d); d.showModal();
  return d;
}
export const ask = (title, text, yes, danger = true) => new Promise(ok => {
  let res = false;
  const d = sheet(title, close => [h('p', text), h('div.row.end', h('button.btn', { onclick: close }, 'Abbrechen'), h('button.btn' + (danger ? '.danger' : '.main'), { onclick: () => { res = true; close(); } }, yes))], '.small');
  d.addEventListener('close', () => ok(res));
});
export const prompt = (title, label, value, yes) => new Promise(ok => {
  let res = null;
  const d = sheet(title, close => {
    const inp = h('input', { value, id: 'prompt', autocomplete: 'off' });
    return h('form', { onsubmit: e => { e.preventDefault(); res = inp.value.trim() || null; close(); } }, h('label', { htmlFor: 'prompt' }, label), inp, h('div.row.end', h('button.btn', { type: 'button', onclick: close }, 'Abbrechen'), h('button.btn.main', yes)));
  }, '.small');
  d.addEventListener('close', () => ok(res)); d.querySelector('input').select();
});
export function segmented(name, options, value, onpick) {
  return h('div.seg', { role: 'radiogroup', 'aria-label': name }, options.map(([v, label]) => h('label', h('input', { type: 'radio', name, checked: v === value, onchange: () => onpick(v) }), h('span', label))));
}
export const pickFile = (accept, multiple = false) => new Promise(ok => {
  const i = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
  i.onchange = () => { ok([...i.files]); i.remove(); }; i.oncancel = () => { ok([]); i.remove(); };
  document.body.append(i); i.click();
});

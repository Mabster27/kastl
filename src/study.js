// Lernansicht.
import { get, onChange, save, setPref, pref, deckIds } from './store.js';
import { queue, pick, preview, answer, today } from './scheduler.js';
import { show } from './cardview.js';
import { editNote } from './editor.js';
import { askClaude } from './tutor.js';
import { h, icon, toast } from './ui.js';
import { span, plural, dayStart } from './util.js';

const NAMES = ['Nochmal', 'Schwer', 'Gut', 'Einfach'];
export function study(deck, leave) {
  const ids = deckIds(deck), session = { n: 0, lastNid: 0, correct: 0 };
  const undo = [];
  let card, open = false, options, shownAt, busy = false, timer;
  const face = h('div.face'), bar = h('i'), left = h('span.left'), dock = h('div.dock');
  const undoBtn = h('button.round', { onclick: back, 'aria-label': 'Rückgängig', title: 'Rückgängig (Z)' }, icon('undo'));
  const editBtn = h('button.quiet', { onclick: edit }, 'Bearbeiten'), suspBtn = h('button.quiet', { onclick: suspend, title: 'Diese Karte nicht mehr abfragen' }, 'Aussetzen');
  const askBtn = h('button.quiet', { onclick: ask, title: 'Frag Claude (F)' }, 'Frag Claude');
  const paper = h('article.paper', { onclick: () => !open && card && reveal() }, face);
  const el = h('section.study',
    h('header', h('button.round', { onclick: quit, 'aria-label': 'Lernen beenden' }, icon('close')), h('div.track', bar), left, undoBtn),
    h('div.stage', paper), dock);

  function next() {
    clearTimeout(timer);
    const q = queue(ids); card = pick(q, session);
    const rest = q.learn.length + q.review.length + q.fresh.length + q.later.length;
    bar.style.width = (session.n ? session.n / (session.n + rest) * 100 : 0) + '%';
    left.textContent = rest ? `noch ${rest}` : ''; undoBtn.disabled = !undo.length;
    if (!card) return finish(q);
    paper.hidden = false; open = false; shownAt = Date.now(); paper.classList.remove('open');
    show(face, card, false); paper.scrollTop = 0;
    dock.replaceChildren(h('button.btn.main.big', { onclick: reveal }, 'Antwort zeigen'), h('div.row.mid', askBtn, editBtn, suspBtn));
  }
  function reveal() {
    if (open) return; open = true; paper.classList.add('open');
    show(face, card, true); options = preview(card);
    dock.replaceChildren(h('div.rate', options.map((o, i) => h('button.r' + (i + 1), { onclick: () => rate(i + 1), title: `Taste ${i + 1}` }, h('b', NAMES[i]), h('span', span(o.wait))))), h('div.row.mid', askBtn, editBtn, suspBtn));
  }
  async function rate(r) {
    if (busy || !open) return; busy = true;
    try {
      const a = await answer(card, options[r - 1], r, Date.now() - shownAt);
      undo.push({ ...a, ok: r > 1 }); session.n++; session.lastNid = card.nid; if (r > 1) session.correct++;
      next();
    } catch (e) { toast('Die Antwort konnte nicht gespeichert werden: ' + e.message); } finally { busy = false; }
  }
  async function back() {
    const u = undo.pop(); if (!u || busy) return; busy = true;
    await u.undo(); if (!u.susp) { session.n--; if (u.ok) session.correct--; } session.lastNid = 0; busy = false; next();
  }
  async function suspend() {
    const before = { ...card };
    await save({ cards: [{ ...card, susp: 1 }] });
    const u = { susp: true, undo: () => save({ cards: [before] }) }; undo.push(u);
    toast('Karte ausgesetzt', 'Rückgängig', () => { if (undo.at(-1) === u) back(); }); next();
  }
  async function edit() { const was = open; await editNote(get('notes', card.nid), card.did); if (!get('cards', card.id)) return next(); await show(face, card, was); }
  function ask() { const c = card; askClaude(c, open, () => { if (card?.id === c.id) show(face, card, open); }); }
  function finish(q) {
    paper.hidden = true; card = null; const t = today();
    const wait = q.later[0];
    dock.replaceChildren(h('div.done',
      h('h1', session.n ? 'Fertig für heute' : 'Hier ist gerade nichts fällig'),
      session.n > 0 && h('p', `${plural(session.n, 'Antwort', 'Antworten')}, davon ${Math.round(session.correct / session.n * 100)} % gewusst. Heute insgesamt ${t.done}.`),
      wait && h('p', `${plural(q.later.length, 'Karte kommt', 'Karten kommen')} heute noch einmal, die nächste in ${span(wait.due - Date.now())}.`),
      h('div.row.mid', h('button.btn.main', { onclick: quit }, 'Zurück zum Kasten'),
        q.unseen > 0 && h('button.btn', { onclick: async () => { const e = pref('extraNew', null), day = dayStart(); await setPref('extraNew', { day, n: (e?.day === day ? e.n : 0) + 10 }); next(); } }, '10 neue Karten dazu'))));
    if (wait) timer = setTimeout(next, Math.max(1000, wait.due - Date.now() - 20 * 60000));
  }
  function key(e) {
    if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'Enter') { if (!card) return; e.preventDefault(); open ? rate(3) : reveal(); }
    else if (open && /^[1-4]$/.test(e.key)) rate(+e.key);
    else if (e.key === 'z') back(); else if (e.key === 'e' && card) edit(); else if (e.key === 'f' && card) { e.preventDefault(); ask(); } else if (e.key === 'Escape') quit();
  }
  function quit() { clearTimeout(timer); removeEventListener('keydown', key); leave(); }
  addEventListener('keydown', key); next();
  return el;
}

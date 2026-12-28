// Lernplan mit FSRS, dem Verfahren, das auch Anki verwendet: Es schätzt, wie
// lange du eine Karte behältst, und fragt sie kurz vor dem Vergessen wieder ab.
import { fsrs } from 'ts-fsrs';
import { S, all, get, pref, save, remove } from './store.js';
import { DAY, dayStart, addDays, newId } from './util.js';

export const RETENTION = { ruhig: 0.85, normal: 0.9, intensiv: 0.95 };
let engine, engineKey;
function f() {
  const r = RETENTION[pref('pace', 'normal')] || 0.9;
  if (engineKey !== r) { engine = fsrs({ request_retention: r, enable_fuzz: true, enable_short_term: true }); engineKey = r; }
  return engine;
}
const toFsrs = c => ({
  due: new Date(c.due || Date.now()), stability: c.s || 0, difficulty: c.d || 0, elapsed_days: 0, scheduled_days: c.ivl || 0,
  learning_steps: c.step || 0, reps: c.reps || 0, lapses: c.lapses || 0, state: c.state, last_review: c.last ? new Date(c.last) : undefined,
});
/** Was passiert bei Nochmal(1) / Schwer(2) / Gut(3) / Einfach(4)? */
export function preview(card, now = Date.now()) {
  const res = f().repeat(toFsrs(card), new Date(now));
  return [1, 2, 3, 4].map(r => {
    const n = res[r].card;
    const due = n.state === 2 ? addDays(dayStart(now), Math.max(1, n.scheduled_days)) : n.due.getTime();
    return { ...card, state: n.state, due, s: n.stability, d: n.difficulty, ivl: n.scheduled_days, step: n.learning_steps, reps: n.reps, lapses: n.lapses, last: now,
      wait: n.state === 2 ? Math.max(1, n.scheduled_days) * DAY : due - now };
  });
}
export async function answer(card, next, rating, took) {
  const before = { ...card };
  const { wait, ...rec } = next;
  const rev = { id: newId(), cid: card.id, r: rating, state: card.state, ivl: wait, last: card.ivl || 0, t: Math.min(took, 60000), d: rec.d };
  await save({ cards: [rec], reviews: [rev] });
  return { undo: () => Promise.all([save({ cards: [before] }), remove({ reviews: [rev.id] })]) };
}

export function today(now = Date.now()) {
  const from = dayStart(now); let done = 0, fresh = 0, again = 0;
  for (const r of S.reviews.values()) if (!r.del && r.id >= from) { done++; if (r.state === 0) fresh++; if (r.r === 1) again++; }
  return { done, fresh, again };
}
export function newLeft(now) {
  const extra = pref('extraNew', null);
  const add = extra && extra.day === dayStart(now) ? extra.n : 0;
  return Math.max(0, pref('newPerDay', 15) + add - today(now).fresh);
}
/** Fällige Karten; ids = Menge erlaubter Decks oder null für alle. */
export function queue(ids, now = Date.now()) {
  const end = addDays(dayStart(now), 1), q = { learn: [], review: [], fresh: [], later: [], unseen: 0 };
  for (const c of S.cards.values()) {
    if (c.del || c.susp || (ids && !ids.has(c.did))) continue;
    if (c.state === 0) q.fresh.push(c);
    else if (c.state === 2) { if (c.due < end) q.review.push(c); }
    else if (c.due <= now) q.learn.push(c);
    else if (c.due < end) q.later.push(c);
  }
  q.unseen = q.fresh.length;
  q.fresh.sort((a, b) => a.pos - b.pos || a.id - b.id);
  q.fresh.length = Math.min(q.fresh.length, newLeft(now));
  q.review.sort((a, b) => a.due - b.due || (a.id * 7919 % 9973) - (b.id * 7919 % 9973));
  q.learn.sort((a, b) => a.due - b.due); q.later.sort((a, b) => a.due - b.due);
  return q;
}
/** Zähler je Deck in einem Durchgang (für die Startseite). */
export function counts(now = Date.now()) {
  const end = addDays(dayStart(now), 1), m = new Map();
  for (const c of S.cards.values()) {
    if (c.del) continue;
    let e = m.get(c.did); if (!e) m.set(c.did, e = { due: 0, fresh: 0, total: 0 });
    e.total++;
    if (c.susp) continue;
    if (c.state === 0) e.fresh++; else if (c.due < end) e.due++;
  }
  return m;
}
const AHEAD = 20 * 60000; // Lernkarten dürfen bis zu 20 Min. zu früh kommen, statt dich warten zu lassen
export function pick(q, session, now = Date.now()) {
  const other = list => list.find(c => c.nid !== session.lastNid) || list[0];
  if (q.learn.length) return q.learn[0];
  const r = q.review.length, n = q.fresh.length;
  if (r || n) {
    const freshNow = n && (!r || session.n % Math.ceil((r + n) / n) === 0);
    return other(freshNow ? q.fresh : q.review);
  }
  return q.later[0] && q.later[0].due <= now + AHEAD ? q.later[0] : null;
}

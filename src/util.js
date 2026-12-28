// Kleine Helfer, die überall gebraucht werden.
export const DAY = 86400000;
export const ROLLOVER = 4; // Ein neuer Lerntag beginnt um 4 Uhr früh (wie in Anki)

let lastId = 0;
export const newId = () => (lastId = Math.max(Date.now(), lastId + 1));
export const newGuid = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(36)).join('').slice(0, 10);

/** Beginn des Lerntags (4 Uhr), in dem t liegt. */
export function dayStart(t = Date.now()) {
  const d = new Date(t);
  if (d.getHours() < ROLLOVER) d.setDate(d.getDate() - 1);
  d.setHours(ROLLOVER, 0, 0, 0);
  return d.getTime();
}
/** Lerntag-Beginn n Tage nach t; rechnet über Sommer-/Winterzeit richtig. */
export function addDays(t, n) {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
}
export async function sha1(buf) {
  const h = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export function stripHtml(s) {
  return s.replace(/<(br|div|p|li|tr)\b[^>]*>/gi, ' ').replace(/<img\b[^>]*>/gi, ' [Bild] ').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
export const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const plural = (n, one, many) => `${n.toLocaleString('de-AT')} ${n === 1 ? one : many}`;
export function span(ms) {
  const m = ms / 60000;
  if (m < 60) return `${Math.max(1, Math.round(m))} Min.`;
  if (m < 60 * 24) return `${Math.round(m / 60)} Std.`;
  const d = Math.round(ms / DAY);
  if (d < 31) return d === 1 ? '1 Tag' : `${d} Tage`;
  if (d < 365) return `${(d / 30.4).toLocaleString('de-AT', { maximumFractionDigits: 1 })} Mon.`;
  return `${(d / 365).toLocaleString('de-AT', { maximumFractionDigits: 1 })} J.`;
}
export const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm' };
export const mimeOf = name => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

// Abgleich zwischen Geräten. In der Cloud liegt eine Datei mit allen Karten und
// ein Ordner mit Bildern. Beim Abgleich wird Datensatz für Datensatz verglichen:
// Die jüngere Änderung gewinnt, Antworten von allen Geräten werden zusammengeführt.
import { gzipSync, gunzipSync, strToU8, strFromU8 } from 'fflate';
import { S, TABLES, writeRaw, all, blobs, kv, local } from './store.js';
import { connect, NeedLogin, Conflict } from './cloud.js';

const FILE = 'kastl-daten.json.gz', FORMAT = 1;
export const status = { state: 'off', text: '', at: 0, provider: '' };
const subs = new Set();
export const onStatus = f => subs.add(f);
const set = (state, text = '') => { Object.assign(status, { state, text }); subs.forEach(f => f()); };

const newer = (a, b) => a.mod !== b.mod ? a.mod > b.mod : JSON.stringify(a) > JSON.stringify(b);
/** Vergleicht zwei Stände. take = von dort übernehmen, push = hier gibt es Neues. */
export function compare(mine, theirs) {
  const take = {}; let push = false;
  for (const t of TABLES) {
    const other = new Map((theirs[t] || []).map(r => [r.id, r]));
    take[t] = [];
    for (const r of other.values()) { const m = mine[t].get(r.id); if (!m || newer(r, m)) take[t].push(r); else if (!push && newer(m, r)) push = true; }
    if (!push) for (const id of mine[t].keys()) if (!other.has(id)) { push = true; break; }
  }
  return { take, push };
}
const pack = () => gzipSync(strToU8(JSON.stringify({ format: FORMAT, ...Object.fromEntries(TABLES.map(t => [t, [...S[t].values()]])) })), { level: 6 });

let running = null, again = false;
export function sync(onPulled) {
  if (running) { again = true; return running; }
  running = run(onPulled).finally(() => { running = null; if (again) { again = false; sync(onPulled); } });
  return running;
}
async function run(onPulled) {
  let cloud;
  try {
    const c = await kv.get('cloud');
    if (!c) return set('off');
    status.provider = c.name;
    if (!navigator.onLine) return set('offline');
    set('busy', 'Gleiche ab');
    cloud = await connect();
    const haveBlobs = await blobs.keys();
    for (let tries = 0; ; tries++) {
      const version = local.version, synced = await kv.get('syncedVersion');
      const rev = await cloud.rev(FILE);
      let push = rev === null || synced !== version || local.fresh !== true;
      if (rev !== null && (rev !== cloud.lastRev || push)) {
        const got = await cloud.get(FILE);
        const data = JSON.parse(strFromU8(gunzipSync(got.bytes)));
        if (data.format > FORMAT) throw new Error('Auf einem anderen Gerät läuft eine neuere Version. Bitte Kastl hier neu laden.');
        const d = compare(S, data);
        const n = TABLES.reduce((s, t) => s + d.take[t].length, 0);
        if (n) { await writeRaw(d.take); onPulled?.(n); }
        push = d.push; cloud.lastRev = got.rev;
      }
      // Bilder zuerst hochladen, damit nie eine Karte ohne ihr Bild in der Cloud steht
      if (rev === null) await kv.set('uploaded:' + cloud.name, []);
      if (push) await media(cloud, haveBlobs, 'up');
      if (push) {
        try { cloud.lastRev = await cloud.put(FILE, pack(), rev === null ? null : cloud.lastRev); }
        catch (e) { if (e instanceof Conflict && tries < 4) continue; throw e; }
      }
      await cloud.remember(cloud.lastRev);
      await kv.set('syncedVersion', version); local.fresh = true;
      break;
    }
    await media(cloud, haveBlobs, 'down', onPulled);
    status.at = Date.now(); await kv.set('syncedAt', status.at);
    set('ok');
  } catch (e) {
    if (e instanceof NeedLogin) set('login');
    else if (e instanceof TypeError && !navigator.onLine) set('offline');
    else { console.error(e); set('error', e instanceof TypeError ? 'Keine Verbindung zur Cloud' : e instanceof Conflict ? 'Ein anderes Gerät gleicht gerade ab. Versuch es gleich noch einmal.' : e.message); }
  }
}
async function media(cloud, have, dir, onPulled) {
  const refs = new Set(all('media').map(m => m.hash));
  let jobs;
  if (dir === 'up') {
    const uploaded = new Set((await kv.get('uploaded:' + cloud.name)) || []);
    jobs = [...refs].filter(h => have.has(h) && !uploaded.has(h));
    if (!jobs.length) return;
    const there = await cloud.list('medien');
    jobs = jobs.filter(h => !there.has(h));
    await pool(jobs, async h => cloud.put('medien/' + h, (await blobs.get(h)).buf), 'Lade Bilder hoch');
    await kv.set('uploaded:' + cloud.name, [...refs].filter(h => have.has(h)));
  } else {
    jobs = [...refs].filter(h => !have.has(h));
    await pool(jobs, async h => { const g = await cloud.get('medien/' + h); if (g) { await blobs.put([{ hash: h, buf: g.bytes.buffer }]); have.add(h); } }, 'Lade Bilder');
    if (jobs.length) onPulled?.(0);
  }
}
async function pool(jobs, f, label) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < jobs.length) { await f(jobs[i++]); set('busy', `${label}: ${++done} von ${jobs.length}`); } }));
}

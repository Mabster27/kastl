// Kleines Beispieldeck zum Ausprobieren.
import { ensureDeck, addMedia, save } from './store.js';
import { BASIC, OCCLUSION } from './notetypes.js';
import { syncCards } from './anki.js';
import { shapesToField } from './template.js';
import { newId } from './util.js';
import { strToU8 } from 'fflate';

const T = [
  ['Was bedeutet <b>avaskulär</b>?', 'Ohne Blutgefäße<br><small>a = ohne, vaskulär = die Gefäße betreffend. Beispiel: Gelenkknorpel</small>'],
  ['Was bedeutet <b>aneural</b>?', 'Ohne Nerven<br><small>Deshalb tut geschädigter Knorpel selbst nicht weh.</small>'],
  ['Was ist die <b>Tibia</b>?', 'Das Schienbein: der kräftigere der beiden Unterschenkelknochen, trägt fast die ganze Last'],
  ['Was ist die <b>Fibula</b>?', 'Das Wadenbein: der dünne Unterschenkelknochen auf der Außenseite'],
  ['Was bedeutet <b>Osseointegration</b>?', 'Der Knochen wächst direkt an die Oberfläche eines Implantats an, ohne Bindegewebe dazwischen'],
];
const bone = '#fbf3df', line = '#4a2a35';
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="720" viewBox="0 0 640 720"><rect width="640" height="720" fill="#fff"/>
<g fill="${bone}" stroke="${line}" stroke-width="5" stroke-linejoin="round">
<path d="M262 74c-6 90-4 150-22 206-10 30-22 40-20 66 2 28 36 34 58 22 14-8 22-8 36 0 24 12 58 4 58-26 0-24-14-36-22-64-14-56-12-116-14-204a37 37 0 1 0-74 0z"/>
<path d="M232 392c-8 20 4 40 20 54 16 60 18 140 16 206-2 24 62 26 62 0-2-70 6-140 26-206 14-14 22-34 12-54-20-12-46-6-68-4-22-2-48-8-68 4z"/>
<path d="M392 430c-14 2-20 18-14 32 10 60 4 130-2 196 2 18 26 18 30 0 0-66 6-136 8-196 6-16-4-34-22-32z"/>
<path d="M264 300c10-20 56-20 66 0 6 20-12 46-33 48-21-2-39-28-33-48z"/></g>
<g stroke="${line}" stroke-width="3"><path d="M336 160h110M330 322h-130M338 560h-150M412 560h50" fill="none"/></g>
<g font-family="Arial,sans-serif" font-size="30" fill="${line}"><text x="456" y="170">Femur</text><text x="190" y="332" text-anchor="end">Patella</text><text x="178" y="570" text-anchor="end">Tibia</text><text x="470" y="570">Fibula</text></g></svg>`;

export async function loadSample() {
  const deck = await ensureDeck('Beispiel Knochen');
  await addMedia('kastl-beispiel-bein.svg', strToU8(SVG));
  const box = (ord, x, y, w) => ({ ord, left: x / 640, top: y / 720, width: w / 640, height: 48 / 720, hideAll: true });
  const occ = shapesToField([box(0, 448, 138, 112), box(1, 84, 300, 114), box(2, 100, 538, 86), box(3, 462, 538, 104)]);
  const notes = [{ ntid: OCCLUSION, fields: [occ, '<img src="kastl-beispiel-bein.svg">', 'Wie heißt dieser Knochen?', '', ''] }, ...T.map(f => ({ ntid: BASIC, fields: f }))]
    .map((n, i) => ({ ...n, id: newId(), guid: 'kastlbsp' + i, tags: '' }));
  await save({ notes, cards: notes.flatMap(n => syncCards(n, deck.id, []).add) });
}

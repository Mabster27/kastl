// Eingebaute Kartentypen. Feste IDs, damit sie auf allen Geräten gleich sind.
const css = `.card { font-size: 20px; text-align: center; }\n.cloze { font-weight: bold; }`;
export const BASIC = 1700000000001, REVERSED = 1700000000002, OCCLUSION = 1700000000003;
const back = '{{FrontSide}}\n\n<hr id=answer>\n\n';
export const BUILTIN = [
  { id: BASIC, name: 'Kastl Einfach', kind: 0, css, fields: ['Vorderseite', 'Rückseite'], mod: 1,
    templates: [{ name: 'Karte 1', q: '{{Vorderseite}}', a: back + '{{Rückseite}}' }] },
  { id: REVERSED, name: 'Kastl Einfach (beide Richtungen)', kind: 0, css, fields: ['Vorderseite', 'Rückseite'], mod: 1,
    templates: [{ name: 'Karte 1', q: '{{Vorderseite}}', a: back + '{{Rückseite}}' }, { name: 'Karte 2', q: '{{Rückseite}}', a: back + '{{Vorderseite}}' }] },
  // Feldreihenfolge und Aufbau wie Ankis eigene Bildabdeckung, damit der Rückexport dort läuft.
  { id: OCCLUSION, name: 'Kastl Bildabdeckung', kind: 1, stock: 6, mod: 1,
    css: css + `\n#image-occlusion-canvas { --inactive-shape-color: #ffeba2; --active-shape-color: #ff8e8e; --inactive-shape-border: 1px #212121; --active-shape-border: 1px #212121; --highlight-shape-color: #ff8e8e00; --highlight-shape-border: 1px #ff8e8e; }`,
    fields: ['Occlusion', 'Image', 'Header', 'Back Extra', 'Comments'],
    templates: [{ name: 'Bildabdeckung', q: io(false), a: io(true) }] },
];
function io(answer) {
  return `{{#Header}}<div>{{Header}}</div>{{/Header}}
<div style="display: none">{{cloze:Occlusion}}</div>
<div id="err"></div>
<div id="image-occlusion-container">
    {{Image}}
    <canvas id="image-occlusion-canvas"></canvas>
</div>
<script>
try { anki.imageOcclusion.setup(); } catch (exc) { document.getElementById("err").innerHTML = "Fehler: " + exc; }
</script>
${answer ? '{{#Back Extra}}<div>{{Back Extra}}</div>{{/Back Extra}}' : ''}`;
}

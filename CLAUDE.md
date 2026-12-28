# Kastl

Karteikarten-App als Ersatz für Anki. Web-App (PWA) für Windows, iPhone und iPad.

## Zusammenarbeit
- Antworte auf Deutsch. Fachbegriffe immer gleich miterklären; der Besitzer hat vorher noch nie mit GitHub gearbeitet.
- Oberflächentexte auf Deutsch, per Du, ohne technische Begriffe.

## Entscheidungen
- Web-App statt nativer App: kein Mac vorhanden, kein App Store.
- Ersetzt Anki. Import von .apkg/.colpkg mit Lernstand, Rückexport als .apkg muss immer funktionieren.
- Anlass: Anki wirkt veraltet, hat zu viele Einstellungen, Karten erstellen ist umständlich. Neue Einstellungen daher nur, wenn es wirklich nicht anders geht.
- Kartentypen: Vorderseite/Rückseite und Bildabdeckung. Importierte Lückentexte werden angezeigt.
- Abgleich über Dropbox oder OneDrive, kein eigener Server. OneDrive verlangt bei Web-Apps alle 24 Stunden eine neue Anmeldung.

- Keine laufenden Zusatzkosten: KI nur über Kopieren und Öffnen von Claude (`src/tutor.js`), keine API.

## Aufbau
- JavaScript ohne Framework, esbuild. `npm install`, `npm run build` erzeugt `docs/` (GitHub Pages liefert diesen Ordner aus). `docs/` nach jeder Änderung neu bauen und mit committen, nie von Hand bearbeiten.
- `src/store.js` IndexedDB + Arbeitsspeicher; jeder Datensatz hat `mod`, Gelöschtes bleibt als `{ id, mod, del: 1 }`.
- `src/sync.js` Abgleich je Datensatz, jüngere Änderung gewinnt. Ändert sich das Datenformat unverträglich, `FORMAT` erhöhen.
- `src/anki.js` Import/Export, `src/scheduler.js` FSRS, `src/template.js` und `src/cardview.js` Kartenvorlagen und Anzeige.
- Eingebaute Kartentypen (`src/notetypes.js`) haben feste IDs. IDs, Feldreihenfolge und den Datenbanknamen `kastl` nicht ändern, sonst gehen vorhandene Karten verloren.
- Karteninhalte sind fremdes HTML: immer durch DOMPurify, keine Skripte ausführen.
- `public/config.js` enthält nur öffentliche App-Kennungen. Niemals ein App-Secret oder Token committen.

## Tests
`pip install anki playwright`, dann `python3 test/fixtures.py /tmp/fx` (erzeugt Decks mit dem echten Anki), `python3 test/run.py` (Import, Export, Abgleich mit nachgebauten Cloud-Servern), `python3 test/ui.py` (Bedienung, Bildschirmfotos in /tmp/s).

## Stand
- Seit 28.12.2026 online unter https://mabster27.github.io/kastl/ und vom Besitzer auf Windows und iOS mit Dropbox-Abgleich in Betrieb. Die Karten dort sind echt: Änderungen an Speicher oder Abgleich vorher gründlich testen.
- OneDrive ist eingebaut, aber nicht eingerichtet und nie mit echtem Konto getestet.

## Offen
- LaTeX-Formeln, eigener Editor für Lückentexte

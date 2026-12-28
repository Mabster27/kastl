# Kastl einrichten

Kastl ist eine Web-App: ein Programm, das im Browser läuft und sich auf iPhone, iPad und PC wie eine App installieren lässt. Der fertige Teil liegt im Ordner `docs` (so heißt er, weil GitHub Pages nur diesen Namen anbietet). Du brauchst dafür kein Programmierwerkzeug.

## 1. Ins Internet stellen (einmalig)

Damit iPhone und iPad die App laden können, muss sie unter einer https-Adresse liegen. Das übernimmt GitHub Pages direkt aus diesem Repository:

1. Auf github.com im Repository **Settings → Pages** öffnen.
2. **Source:** Deploy from a branch. **Branch:** `main`, Ordner `/docs`. **Save**.
3. Nach ein paar Minuten steht dort die Adresse deiner App.

Im kostenlosen GitHub-Tarif geht das nur mit einem öffentlichen Repository. Öffentlich ist dann der Programmcode, nicht deine Karten: Die bleiben auf deinen Geräten und in deiner Cloud.

## 2. Cloud verbinden (einmalig)

Du meldest Kastl bei deinem Cloud-Anbieter als eigene kleine App an und bekommst dafür eine Kennung. Sie ist kein Passwort und darf öffentlich sein. Kastl sieht nur seinen eigenen Ordner, nicht deine übrigen Dateien.

Du brauchst **einen** der beiden Anbieter:

| | Dropbox | OneDrive |
|---|---|---|
| Einrichtung | nur ein Dropbox-Konto nötig | zusätzlich ein Microsoft-Entra-Verzeichnis nötig (Microsofts Verwaltung für App-Anmeldungen) |
| Anmeldung am Gerät | einmal | alle 24 Stunden neu; Vorgabe von Microsoft für Web-Apps |

### Dropbox

1. https://www.dropbox.com/developers/apps → **Create app**
2. **Scoped access**, dann **App folder**, einen Namen vergeben (muss weltweit einmalig sein, z. B. `Kastl-JT`).
3. Reiter **Permissions**: `files.metadata.read`, `files.content.read` und `files.content.write` ankreuzen, **Submit**.
4. Reiter **Settings**: bei **Redirect URIs** die Adresse deiner App eintragen, genau so, wie sie in Kastl unter *Einstellungen → Geräte abgleichen* steht (mit `/` am Ende).
5. Den **App key** kopieren (nicht das App secret).

### OneDrive

1. https://entra.microsoft.com → **App-Registrierungen → Neue Registrierung**. Kommt die Meldung, dass dein Konto kein Verzeichnis hat, musst du zuerst ein Azure-Konto anlegen.
2. Kontotypen: **Konten in einem beliebigen Organisationsverzeichnis und persönliche Microsoft-Konten**.
3. Umleitungs-URI: Plattform **Single-Page-Webanwendung (SPA)**, dazu die Adresse deiner App (mit `/` am Ende).
4. **API-Berechtigungen → Microsoft Graph → Delegierte Berechtigungen**: `Files.ReadWrite.AppFolder` und `offline_access`.
5. Die **Anwendungs-ID (Client)** kopieren.

### Kennung eintragen

Die Kennung in `public/config.js` zwischen die Anführungszeichen setzen, neu bauen (`npm run build`) und hochladen. Claude kann das für dich machen. Danach in Kastl auf jedem Gerät: *Einstellungen → Mit … verbinden*.

## 3. Installieren

- **iPhone und iPad:** Adresse in Safari öffnen → Teilen → **Zum Home-Bildschirm**. Kastl danach immer über das Symbol öffnen und auch dort mit der Cloud verbinden: Die installierte App und Safari haben getrennte Speicher.
- **Windows:** Adresse in Edge oder Chrome öffnen → Installieren-Symbol in der Adressleiste.

## 4. Decks aus Anki holen

In Anki am PC: **Datei → Exportieren**, Format „Anki-Kartenstapel (.apkg)“, „Lernplaninformationen einbeziehen“ und „Medien einbeziehen“ ankreuzen. Die Datei in Kastl öffnen oder ins Fenster ziehen. Auch ganze Sammlungen (`.colpkg`) gehen. Importiere auf **einem** Gerät, der Rest kommt über die Cloud.

## Gut zu wissen

- **Sicherung:** *Einstellungen → Alles exportieren* erzeugt eine `.apkg`, die Kastl und Anki lesen können. Mach das ab und zu.
- **Wer gewinnt?** Änderst du dieselbe Karte auf zwei Geräten, zählt die spätere Änderung. Antworten von beiden Geräten bleiben erhalten.
- **Nicht übernommen:** Skripte (JavaScript) in Kartenvorlagen, LaTeX-Formeln (werden als Text angezeigt), Filterdecks (Karten kommen in ihr Stammdeck), Deck-Optionen.
- **Tasten am PC:** Leertaste zeigt die Antwort, 1 bis 4 bewertet, Z macht rückgängig, E bearbeitet, F fragt Claude.
- **Frag Claude:** kopiert Karte und Frage und öffnet Claude (läuft über dein normales Claude-Konto, ohne Zusatzkosten). Die Antwort fügst du in Kastl ein, wenn sie auf die Rückseite soll.

## Selbst weiterentwickeln

Du brauchst Node.js (führt JavaScript außerhalb des Browsers aus). Im Projektordner:

    npm install
    npm run build     # baut den Ordner docs neu
    npm start         # baut und startet die App lokal

| Datei | Aufgabe |
|---|---|
| `src/anki.js` | Anki-Dateien lesen und schreiben |
| `src/scheduler.js` | Lernplan (FSRS) |
| `src/template.js`, `src/cardview.js` | Kartenvorlagen und Anzeige |
| `src/store.js` | Speicher auf dem Gerät |
| `src/sync.js`, `src/cloud.js` | Abgleich, OneDrive und Dropbox |
| `src/app.js`, `src/study.js`, `src/editor.js`, `src/app.css` | Oberfläche |
| `test/` | Tests gegen das echte Anki (Python, Pakete `anki` und `playwright`) |

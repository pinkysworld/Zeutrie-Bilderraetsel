# Zeutrie-Bilderrätsel

Ein Bilderrätsel für den Browser: Ein Foto wird Stück für Stück aufgedeckt, und die Zuschauer raten, was zu sehen ist.
Die Bilder lädt man selbst hoch.

## Funktionen

- **Aufdecken in etwa 25 Sekunden** (einstellbar von 3 bis 300 s), Teil für Teil in zufälliger Reihenfolge
- **Nächstes Bild automatisch** (nach einer einstellbaren Lösungspause) **oder per Button**
- Form der Teile: **Scherben**, **Waben** oder **Kacheln**, Anzahl der Teile einstellbar
- **Bilder selbst hochladen** per Drag & Drop oder Dateiauswahl; der Bildtitel wird nach dem Aufdecken als Lösung eingeblendet
- Reihenfolge der Bilder ändern, zufällige Reihenfolge, Endlosschleife
- **Farben frei einstellbar** (Hintergrund, Flächen, Akzent, Schrift, Abdeckung, Fugen) plus Vorlagen
- Eigener Titel und optionales Logo
- Vollbild für Beamer oder Fernseher, Bedienung per Tastatur
- Sicherung der gesamten Sammlung (Bilder + Einstellungen) als Datei, z. B. um sie auf einen anderen Rechner zu übertragen

### Tastatur

| Taste | Funktion |
|---|---|
| Leertaste | Start / Pause |
| → oder Enter | nächstes Bild |
| ← | vorheriges Bild |
| A | sofort auflösen |
| F | Vollbild |

## Wo werden die Bilder gespeichert?

Die App braucht keinen Server und keine Anmeldung. Hochgeladene Bilder werden **nur im Browser des jeweiligen Geräts**
gespeichert (IndexedDB) und verlassen den Rechner nicht. Große Fotos werden beim Hochladen automatisch auf maximal
1920 Pixel verkleinert.

Wichtig:
- Auf einem anderen Gerät oder in einem anderen Browser ist die Sammlung zunächst leer. Mit **„Sicherung speichern“**
  und **„Sicherung laden“** lässt sie sich übertragen.
- Wer die Browserdaten löscht, löscht auch die Bilder. Eine Sicherung schützt davor.
- Im privaten Fenster werden die Bilder nach dem Schließen verworfen.

## Starten

### Online über GitHub Pages
Im Repository unter **Settings → Pages** als Quelle „Deploy from a branch“, Branch `main`, Ordner `/ (root)` wählen.
Danach ist die App unter `https://<benutzer>.github.io/Zeutrie-Bilderraetsel/` erreichbar.

### Lokal
Beliebigen statischen Webserver im Projektordner starten, z. B.:

```bash
python3 -m http.server 8000
```

und `http://localhost:8000` öffnen.

## Technik

Reines HTML, CSS und JavaScript ohne Abhängigkeiten oder Build-Schritt.

- `index.html` – Oberfläche
- `css/style.css` – Gestaltung, Farben als CSS-Variablen
- `js/reveal.js` – Aufdeck-Mechanik (Canvas)
- `js/db.js` – Bildspeicher im Browser (IndexedDB)
- `js/app.js` – Spielablauf, Bilderverwaltung, Einstellungen

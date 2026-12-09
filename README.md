# Zeutrie-Bilderrätsel

Ein Bilderrätsel für den Browser: Ein Foto wird Stück für Stück aufgedeckt, und die Zuschauer raten, was zu sehen ist.
Die Bilder lädt man selbst hoch.

## Funktionen

- **Startbild mit rund 50 Sechseck-Kacheln** in einem **rot-gelben Farbverlauf**
- **Drei Schwierigkeitsgrade**: Leicht (ca. 30 große Kacheln, zufällig), Mittel (ca. 50, Ränder eher zuerst),
  Schwer (ca. 80 kleine Kacheln, Bildmitte zuletzt) oder eine eigene Kachelzahl
- **Aufdecken in etwa 25 Sekunden** (einstellbar von 3 bis 300 s). Die erste Kachel fällt sofort, die Ränder eher zuerst,
  damit das Motiv in der Bildmitte länger ein Rätsel bleibt
- **Nächstes Bild automatisch** (nach einer einstellbaren Lösungspause) **oder per Button**
- Auflösung in zwei Schritten: erst das ganze Bild, dann der Titel als Lösung
- **Anhalten**, wenn jemand rät: Das Bild bleibt sichtbar, auf Wunsch gibt es mit „+1 Teil“ eine weitere Kachel als Tipp
- **Eigene Bilder**: ganzen Ordner auswählen oder hineinziehen, einzelne Bilder hinzufügen, Reihenfolge ändern.
  Bilder ohne Lösung werden markiert
- Optionale **Punkte für 2–4 Teams**: Wer früh richtig rät, bekommt so viele Punkte, wie noch Kacheln verdeckt sind
- Dezente **Töne** (live erzeugt, abschaltbar)
- **Farben frei einstellbar** (Kacheln mit zwei Verlaufsfarben, Fugen, Hintergrund, Flächen, Akzent, Schrift) plus Vorlagen
- Eigener Titel und optionales Logo, Willkommens- und Abschlussbild
- **Vollbild** für Beamer oder Fernseher: Logo und Titel in der Ecke, die Steuerleiste blendet sich ab
- Sicherung der gesamten Sammlung (Bilder + Einstellungen) als Datei, z. B. um sie auf einen anderen Rechner zu übertragen

### Tastatur

| Taste | Funktion |
|---|---|
| Leertaste | Start / Anhalten / Weiter |
| → | nächstes Bild |
| ← | vorheriges Bild |
| A | sofort auflösen |
| T oder + | eine weitere Kachel als Tipp (beim Anhalten) |
| 1–4 | Punkte für Team 1–4 |
| M | Ton an/aus |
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

### Online
Die App läuft über GitHub Pages: <https://minh.systems/Zeutrie-Bilderraetsel/>

### Als App installieren
Die Seite lässt sich in Chrome oder Edge (Android, Windows) über „App installieren“ bzw. „Zum Startbildschirm hinzufügen“
wie eine App anlegen. Sie startet dann im eigenen Fenster und funktioniert auch ohne Internet (`sw.js`, `manifest.webmanifest`).

### Android- und Windows-App
Unter `apps/` liegen dünne Hüllen, die die Web-Dateien unverändert einbetten und offline ausliefern:

- `apps/android` – WebView-App (Kotlin). Bauen: `./gradlew assembleRelease` (signiert mit `keystore.properties`,
  nicht im Git). Ergebnis: `app/build/outputs/apk/release/app-release.apk`
- `apps/windows` – WebView2-App (.NET 8, WinForms). Bauen: `dotnet publish -c Release -o publish`.
  Ergebnis: eine einzelne `Zeutrie-Bilderraetsel.exe`, ohne dass .NET installiert sein muss

Beide laden die Seite von der internen Adresse `https://app.zeutrie.invalid/`. Daran hängt der Bildspeicher: nie ändern.
Die Bilder bleiben im App-Speicher des Geräts; Übertragen geht wie im Browser mit der Sicherungsdatei.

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
- `js/audio.js` – Klangeffekte (Web Audio)
- `js/db.js` – Bildspeicher im Browser (IndexedDB)
- `js/app.js` – Spielablauf, Bilderverwaltung, Einstellungen
- `sw.js` – Offline-Betrieb der installierten Web-App (bei neuen Dateien die Liste `FILES` ergänzen)
- `icons/` – App-Symbole

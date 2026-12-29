# Kompressor-Logbuch

Web-App (PWA) für Füllungen, Betriebsstunden, Wartung, Öl und Filter eines Tauchkompressors (vorbelegt für BAUER Junior II).
Läuft am PC und auf dem Handy, auch ohne Netz. Die Daten liegen im eigenen Google Drive, gleiches Prinzip wie bei der Burgen-Erfassung.

> Dieses Repository enthält nur Programmcode. Persönliche Daten und Sicherungen gehören nicht hierher (siehe `.gitignore`).

Einrichtung: [EINRICHTUNG.md](EINRICHTUNG.md)

## Aufbau

| Pfad | Inhalt |
|---|---|
| `web/app.js` | Oberfläche |
| `web/js/daten.js` | Logik: Füllungen, Wartung, Auswertung, Sicherungen, CSV |
| `web/js/modell.js` | Felder und Umwandlung in Zeilen der Google-Tabelle |
| `web/js/db.js` | Lokaler Speicher (IndexedDB) |
| `web/js/sync.js` | Abgleich lokal ⇄ Google Drive |
| `web/js/google.js` | Google-Anmeldung, Drive und Tabelle |
| `web/js/standard.js` | Vorgaben: Wartungsarten, Intervalle, Ersatzteile |
| `web/sw.js` | Offline-Betrieb. Neue Dateien dort in die Liste eintragen |
| `werkzeug/export_alt.py` | Übernahme aus dem bisherigen Logbuch (`kompressor.sqlite`) |
| `.github/workflows/deploy.yml` | Veröffentlicht `web/` bei jedem Push auf `main` |

Es gibt keinen Build-Schritt und keine Zusatzpakete.

## Abgleich

- Je Eintrag gewinnt die zuletzt geänderte Fassung.
- Gelöschtes wird nur markiert und lässt sich in der App zurückholen. Eine fehlende Zeile löscht nie etwas.
- Ist eine Zeile der Tabelle unlesbar, hält der Abgleich an und nennt Blatt und Zeile, statt etwas zu überschreiben.

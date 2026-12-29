# Einrichtung (einmalig)

Die Google-Seite ist durch die Burgen-App schon erledigt: gleiche Adresse (`https://climbingjetz.github.io`), gleiche Client-ID.

## 1. Repository auf GitHub anlegen
1. <https://github.com/new> öffnen, Name `kompressor`, Sichtbarkeit **Public**, nichts anhaken → **Create repository**.
2. Im neuen Repository: **Settings** → **Pages** → **Source: GitHub Actions**.

## 2. Code hochladen
Im Ordner `kompressor` (PowerShell):
```powershell
git init -b main
git add .
git commit -m "Kompressor-Logbuch als Web-App"
git remote add origin https://github.com/climbingjetz/kompressor.git
git push -u origin main
```
Nach ein bis zwei Minuten läuft die App unter <https://climbingjetz.github.io/kompressor/>.

## 3. Daten übernehmen (nur am PC)
1. Das alte Logbuch schließen und ab jetzt nicht mehr benutzen.
2. App öffnen → Wolke oben → **Aus Datei wiederherstellen** → die Datei `kompressor_uebernahme.json` aus `kompressor_logbuch\data` wählen.
3. Danach **Mit Google anmelden & verbinden**. Im selben Browser wie die Burgen-App ist die Client-ID schon da.

In Google Drive entsteht der Ordner **Kompressor-Logbuch** mit der Tabelle **Kompressor-DB** und dem Ordner **Sicherungen**.

Kamen im alten Logbuch noch Einträge dazu, die Datei vorher neu erzeugen:
```powershell
py -3 werkzeug\export_alt.py ..\kompressor_logbuch\data\kompressor.sqlite ..\kompressor_logbuch\data\kompressor_uebernahme.json
```

## 4. Handy
1. Adresse öffnen und „Zum Startbildschirm hinzufügen“.
2. Wolke oben → **Mit Google anmelden & verbinden** (gleiches Konto). Die Daten kommen von selbst, dort **keine** Datei einspielen.
   Fragt die App nach der Client-ID: Sie steht in der Burgen-App unter „Daten“ → „Google Drive“.

## Gut zu wissen
- Die Google-Anmeldung gilt etwa eine Stunde. Danach genügt ein Tipp auf „Anmelden & abgleichen“. Erfassen geht immer.
- Die Tabelle ansehen ist in Ordnung, bitte aber nicht von Hand ändern.
- Eine laufende Stoppuhr gibt es nur auf dem Gerät, auf dem sie gestartet wurde.

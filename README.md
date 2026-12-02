# Offline-Webanwendung: Musik & Verbales Arbeitsgedächtnis (UIBK)

Abhängigkeitsfreie, **100 % offline-fähige Webanwendung** für das empirisch-experimentelle Seminar (LV 720413) an der Universität Innsbruck.

## Funktionen
- **Datenschutzfreundlich & Offline-First:** Keine Server, keine externen Skripte/Fonts, kein Tracking. Alle Daten bleiben lokal im Browser (`localStorage`) und werden als R-kompatibles CSV exportiert.
- **Flexible Team-Erhebung & ausbalancierte Zufallszuweisung:** Unterstützt die Versuchsleiter:innen **Martin, Julius, Lillie und Sirka** ohne festes Kontingent pro Person. Im VL-Setup wird automatisch eine ausbalancierte Bedingung zufällig gezogen (oder bei Bedarf frei/abgesprochen ausgewählt).
- **Millisekundengenaues Experiment-Timing:** 5,0 Sek. Fixationskreuz (inkl. Musikstart) → 15 Wörter (1,5 Sek. sichtbar + 0,5 Sek. weiße Pause = 30,0 Sek.) → 0,3 Sek. Fade-out → 8 Sek. Übergang zum Kopfhörer-Absetzen → 90 Sek. freie schriftliche Reproduktion in 15 einzelnen Textfeldern (`spellcheck="false"`).
- **Vollständiger Fragebogen:** Einwilligung, 6-stelliger anonymer VP-Code, Demografie & Screening (Teil A1), musikalische Vorbildung / Kovariate `musik_jahre` (Teil A2), Lerngewohnheiten (Teil A3), Abruf (Teil B) und Nachbefragung (Teil C, inkl. automatischer Filterlogik für Musik-Items).
- **VL-Verwaltung (PIN: `7204`):** Scoring-Review (automatischer VLMT-Abgleich mit Markierung von Tippfehlern/Pluralen, Perseverationen & Intrusionen), Ausschluss-Dokumentation, JSON-Backup & **CSV-Export (`rohdaten_musik_ag.csv`)**.

---

## Schnellstart (auf jedem Laptop)
1. Repository klonen / als ZIP entpacken und Doppelklick auf `index.html` – **oder** die gehostete GitHub-Pages-URL im Browser öffnen.
2. **Hinweis:** Die Daten werden pro Browser gespeichert. Nutzt pro Test-Laptop immer denselben Browser und exportiert nach jeder Erhebungssitzung regelmäßig ein CSV- oder JSON-Backup.

---

## Hosting über GitHub Pages & Offline-Cache (`sw.js`)
1. In GitHub unter **Settings → Pages** die Quelle `Deploy from a branch` (`main` / `/ (root)`) aktivieren.
2. Beim ersten Öffnen der GitHub-Pages-URL registriert die App automatisch den Service Worker (`sw.js`) und speichert alle Dateien lokal im Browser-Cache. Danach funktioniert die App **auch ohne WLAN-Verbindung** im Testraum zuverlässig weiter.
3. **Datenschutz bleibt 100 % lokal:** Über GitHub Pages wird nur der App-Code ausgeliefert; es werden keinerlei Teilnehmendendaten an Server gesendet.
4. **Urheberrecht bei öffentlichem Repo:** Wenn das Repo öffentlich ist und ihr ein urheberrechtlich geschütztes Musikstück nutzt, ladet die MP3s nicht ins Repo hoch – wählt die beiden Dateien stattdessen direkt im VL-Setup über die Buttons **„Lokale Instrumental-/Vokal-Datei wählen“** vom jeweiligen Laptop aus (bleiben lokal im Browser).

---

## Wortliste & Musikdateien anpassen (vor Erhebungsstart)

### 1. Die 15 VLMT-Wörter eintragen
Die finalen 15 Substantive (`Tisch`, `Wolke`, `Hammer`, `Zitrone`, `Keller`, `Feder`, `Pfeife`, `Mantel`, `Glas`, `Lampe`, `Spiegel`, `Wiesel`, `Brief`, `Gurke`, `Anker`) sind bereits in `config.js` eingetragen (`isPlaceholderWords: false`). Falls ihr später noch Wörter anpassen möchtet, könnt ihr dort das Array `words` direkt bearbeiten.

### 2. Finale Musikdateien einbinden
Lege eure beiden auf gleiche Lautheit normalisierten Audiodateien in den Ordner `audio/`:
- `audio/instrumental.mp3`
- `audio/vokal.mp3`

Lade `index.html` danach neu – das grüne Banner im VL-Setup bestätigt, dass beide MP3-Dateien erkannt wurden.

### 3. Lautstärke auf ca. 60 dB(A) kalibrieren
Da jedes Laptop-Kopfhörer-Paar unterschiedlich laut ist, kalibriert jede:r Versuchsleiter:in das eigene Setup vor der ersten Testung einmalig:

1. **Kostenlose dB-App installieren:**
   - **iOS:** *NIOSH Sound Level Meter* (empfohlen, kostenlos & werbefrei) oder *Decibel X*
   - **Android:** *Phyphox* (RWTH Aachen) oder *Decibel X* / *Sound Meter*
2. **Ruhigen Raum wählen:** Grundgeräuschpegel ohne Musik sollte unter 40 dB(A) liegen.
3. **Testton starten:** Im VL-Setup **„Testton Instrumental starten/stoppen“** anklicken (idealerweise bereits mit den finalen, auf identische Lautheit z. B. −14 LUFS normalisierten MP3-Dateien).
4. **Smartphone richtig anlegen:** Das **untere Mikrofon** des Smartphones dicht an bzw. in eine Kopfhörermuschel halten (Ohrmuschel locker auf das Handy legen; Mikrofon nicht mit dem Finger verdecken).
5. **Mittelwert (`LAeq`) ablesen:** Etwa **10–15 Sekunden** messen und die **Systemlautstärke am Laptop** so anpassen, dass der gemittelte Wert (`LAeq` / Durchschnitt in dB(A)) stabil im Bereich **58–62 dB(A)** liegt. Einzelne kurze Spitzen ignorieren.
6. **Plausibilitäts-Check & Stufe merken:** 60 dB(A) entspricht einer **ruhigen, normalen Gesprächslautstärke** – gut hörbar, weder unangenehm laut noch flüsterleise. Die gefundene Systemlautstärke (z. B. `38 %` / `6 Balken`) direkt im Merkfeld des VL-Setups eintragen und für alle Testungen unverändert lassen.

> *Methodischer Hinweis:* Laut Ellermeier & Hellbrück (1998) ist der *Irrelevant Sound Effect* zwischen ca. 50 und 75 dB(A) weitgehend lautstärkeunabhängig. Kleine Messungenauigkeiten von ±3–5 dB durch Smartphone-Mikrofone sind daher unkritisch – entscheidend ist, dass Instrumental- und Vokalversion gleich laut normalisiert sind.

---

## Daten der 4 Laptops in R zusammenführen
Jede:r Versuchsleiter:in exportiert über **VL-Verwaltung (PIN `7204`) → CSV für R exportieren** eine `rohdaten_musik_ag.csv` (oder über *JSON-Backup zusammenführen* direkt auf einem Hauptlaptop).

In R lassen sich alle exportierten CSV-Dateien mit wenigen Zeilen einlesen und kombinieren:

```r
library(tidyverse)

rohdaten <- list.files("Rohdaten/", pattern = "\\.csv$", full.names = TRUE) |>
  map_dfr(read_csv, show_col_types = FALSE)

# Optional: Ausgeschlossene Personen entfernen
daten_clean <- rohdaten |>
  filter(ausschluss == 0)
```
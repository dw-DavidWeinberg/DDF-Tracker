# 🔍 Die drei ??? Tracker

Tracker für Bücher, Hörspiele, Graphic Novels, Videospiele und Filme aus der Welt der drei ???. Die veröffentlichte App liegt unter [ddf-tracker.kwerbeat.com](https://ddf-tracker.kwerbeat.com/).

Der Tracker speichert Besitz und Fortschritt lokal im Browser. Über **Einstellungen → Backup** kannst du deine Sammlung sichern und wiederherstellen. Der Fortschrittsstatus passt zur Medienart und heißt „Gelesen“, „Gehört“, „Gespielt“ oder „Gesehen“.

##PWA (Progressive Web Application) 

Die Webapp kann ganz einfach im Browser verwendet oder auf dem Homescreen installiert werden. 

iOS: DDF-Tracker.KwerBeat.com in Safari aufrufen --> teilen --> zum Home-Bildschirm --> Als Web-App öffnen --> hinzufügen 
Android: DDF-Tracker.KwerBeat.com in Chrome öffnen --> Dreipunkt-Menü --> Installieren und Verknüpfung erstellen --> installieren 


## Reihenfolge
## Bücher
Die App folgt der **offiziellen Kosmos-Reihenfolge** – bestätigt durch den Kosmos-Verlag und dokumentiert auf Wikipedia.

- Bände 1–55: US-Originale in Kosmos-Reihenfolge (weicht von Hörspiel-Zählung ab)
- Band 56+: Deutsche Fortsetzung (Kosmos-Nummerierung)
- Jubiläumsbände 100, 125, 150, 175, 200 = je 3 Teile unter einer Nummer

## Hörspiele
Die Hörspiele folgen der Sortierung von Europa

## Daten und Cover aktualisieren

```bash
python metadata_downloader.py
python cover_downloader.py
python movie_downloader.py
python book_downloader.py --number 1
```

Die ersten beiden Programme fragen nach der Hörspielreihe und unterstützen `--series` für direkte Aufrufe. Der Film-Downloader liest `TMDB_API_KEY` aus der Umgebung oder fragt den Schlüssel verdeckt im Terminal ab.

Der Buch-Downloader ersetzt die Werkdaten durch Titel, Originaltitel, Autor, Ersterscheinung, Übersetzung und deutsche Ersterscheinung aus dem Drei-Fragezeichen-Wiki, soweit verfügbar. Mit `--number` kannst du einzelne Bände wählen und mit `--series` zwischen `mainbooks`, `kidsbooks` und `rbc` wechseln. Ohne Bandnummer läuft der Downloader über die ausgewählte Reihe. Mit `--no-covers` aktualisierst du nur die Metadaten. Die Quellen stehen in [book_sources.txt](book_sources.txt).

Mit `python metadata_downloader.py --kids` werden Kids-Hauptreihe und Kids-Sonderfolgen aus demselben Abruf aktualisiert. Für einen vollständigen Abgleich lässt sich `--all` ergänzen.

Der GitHub-Workflow **Hörspiel-Metadaten aktualisieren** prüft stündlich, ob Drei Metadaten einen neuen GitHub-Release veröffentlicht hat. Neue Releases lösen einen vollständigen Abgleich aus. Donnerstags um 23:48 Uhr (Europe/Berlin) und beim manuellen Start läuft der vollständige Abgleich unabhängig vom Release. Bei Änderungen öffnet oder aktualisiert er einen Pull Request. Dazu muss in GitHub unter **Settings → Actions → General → Workflow permissions** die Option **Allow GitHub Actions to create and approve pull requests** aktiviert sein.

Die Downloader aktualisieren den Startindex `data/catalog-index.json`. Wenn du Cover von Hand hinzufügst, führe anschließend `python catalog_index.py` aus und veröffentliche den aktualisierten Index zusammen mit den Bildern. Zusatzcover einer Folge heißen beispielsweise `1_a.png` und `1_b.webp`.

## Katalog im Redaktionsformular bearbeiten

Starte im Repository `python catalog_editor.py` und öffne `http://127.0.0.1:8765/`.
Wähle die Medienart und eine vorhandene Reihe oder lege mit dem ersten Eintrag eine neue Reihe an.
Wähle unter **Katalogeintrag** einen vorhandenen Titel aus, um seine Daten zu bearbeiten.
Mit **Neuen Eintrag erstellen …** legst du einen weiteren Eintrag an. Der vorgeschlagene Schlüssel ist die nächste Nummer.
Für unnummerierte Einträge kannst du stattdessen einen Textschlüssel vergeben, etwa `winter-spezial`.
Der Schlüssel legt die Zuordnung für Besitz und Fortschritt fest und bleibt beim Bearbeiten gleich.

Das Formular bietet die Metadatenfelder aus dem jeweiligen Reihenindex an. Komplexe Listen wie Kapitel und
Sprecherrollen lassen sich im JSON-Feld bearbeiten. Unter **Links** stehen für Spiele Steam, Google Play,
Apple App Store und die Herstellerseite zur Verfügung. Die App zeigt den bevorzugten Store auf der
Spielkarte und alle hinterlegten Ziele in der Detailansicht.

**Eintrag und Indizes speichern** schreibt die Einzeldatei, den Reihenindex sowie `data/series.json` und
`data/catalog-index.json` lokal. Prüfe danach den Git-Diff und committe und pushe die Änderungen wie gewohnt.

Für vorhandene Hörspiele lässt sich ein **Spotify-Ersatzlink** getrennt speichern. Er liegt unter
`data/overrides/<reihe>/<schlüssel>.json`. Das Formular aktualisiert den Katalogindex beim Speichern.
Der Link aus den Quelldaten erhält automatisch Vorrang, sobald er vorliegt.

## Lokal testen

```bash
python -m http.server 8000
node test.js
python -B -m unittest test_downloaders
```

Öffne für den lokalen Betrieb `http://localhost:8000/`.

Änderungen zum nächsten GitHub-Release stehen im [Changelog](CHANGELOG.md). Die Herkunft der Daten und Cover ist in der [Quellenliste](sources.txt) dokumentiert.

*Vielen Dank an [mycollecto](https://mycollecto.github.io/drei-fragezeichen-tracker/) für den ursprünglichen Lesetracker.*

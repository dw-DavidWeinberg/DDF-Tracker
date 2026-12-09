# Changelog

## v1.0.0 · Release-Entwurf

Erster GitHub-Release. Der Changelog enthält die Änderungen seit dem bisherigen Vergleichsstand [`3c2f04c`](https://github.com/dw-DavidWeinberg/DDF-Tracker/commit/3c2f04c).

### Navigation und Einstellungen

- Die zentrierte Seriennavigation sitzt fest am unteren Bildschirmrand. Bis zu fünf Serien sind direkt anwählbar. Bei mehr als fünf Serien öffnet ein Tipp auf eine Medienkategorie die zugehörigen Serien für fünf Sekunden.
- Auf Smartphones füllen die Einstellungen den Platz zwischen Kopfbereich und Seriennavigation. Die Abschnitte „Serien anzeigen“, „Fortschrittsbalken“, „Backup“ und „Massenauswahl“ sind ausklappbar.
- Die Serienauswahl lässt sich nach Medienkategorie ändern und wird mit „Auswahl übernehmen“ gespeichert.
- Ab 20 % Scrollfortschritt erscheint über dem Menü ein Pfeil, der zum Seitenanfang zurückführt.

### Filter, Suche und Fortschritt

- „Noch nicht“ nennt jetzt den passenden Medienstatus, etwa „Noch nicht gehört“. Mit „Nicht in Besitz“ lassen sich fehlende Ausgaben anzeigen, und „Neueste zuerst“ kehrt die Folgenreihenfolge um.
- Auf schmalen Bildschirmen zeigt „Filter“ die Filter für fünf Sekunden in einer zweiten, seitlich wischbaren Zeile. Der Sortierschalter bleibt in der Hauptzeile. Passt das Suchfeld dort nicht hinein, öffnet eine Lupe die Suche darunter.
- Der Kopfbereich zeigt den Medienfortschritt und den Besitzstand für die aktuelle Serie und über alle sichtbaren Serien. Alle vier Balken lassen sich einzeln ein- oder ausblenden und gemeinsam mit „Auswahl übernehmen“ speichern.
- Mit der Massenauswahl lassen sich mehrere Ausgaben einer Serie auf einmal markieren. Sie akzeptiert Nummern und Bereiche wie `1, 3, 5-10`. Nach der Bestätigung speichert sie „In Besitz“, den passenden Medienstatus oder beides und zeigt eine Erfolgsmeldung ohne Konfetti.

### Serien und Katalog

- Zusätzlich zur Hörspiel-Hauptreihe lassen sich DiE Dr3i, Die drei ??? Kids und die Specials verfolgen.
- Die Filmrubrik enthält neue und alte Filme mit dem Status „Gesehen“. Exozet-Handyspiele und alte PC-Spiele haben den Status „Gespielt“.
- Bei Einträgen mit Metadaten öffnet ein Tipp auf das Cover eine Infokarte. Darin lassen sich weitere Cover durchblättern. Künftige Veröffentlichungen werden bei vorhandenem Tagesdatum gekennzeichnet.
- Die drei Buchreihen enthalten Werkdaten aus dem Drei-Fragezeichen-Wiki. Für die Buch-Hauptreihe sind zusätzliche deutsche und US-Cover aus dem Rocky-Beach-Archiv verfügbar.
- „Neue Videospiele“ ist in der Oberfläche ausgeblendet. Katalogeinträge, Cover und gespeicherter Fortschritt bleiben erhalten.

### Daten und Technik

- Die App lädt beim Start einen kompakten Katalogindex. Vollständige Metadaten lädt sie beim Öffnen einer Infokarte nach.
- Separate Downloader aktualisieren Hörspielmetadaten, Cover, Buchdaten und Filmdaten. Der bisherige Workflow zum automatischen Cover-Download wurde entfernt.
- Die Herkunft der Daten und Cover ist in [sources.txt](sources.txt) dokumentiert.

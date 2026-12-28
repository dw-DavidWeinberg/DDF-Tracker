# Changelog

## v1.0.0 · Release-Entwurf

Erster GitHub-Release. Der Changelog enthält die Änderungen seit dem bisherigen Vergleichsstand [`3c2f04c`](https://github.com/dw-DavidWeinberg/DDF-Tracker/commit/3c2f04c).

### Navigation und Einstellungen

- Die zentrierte Seriennavigation sitzt fest am unteren Bildschirmrand. Bis zu fünf Serien sind direkt anwählbar. Bei mehr als fünf Serien öffnet ein Tipp auf eine Medienkategorie die zugehörigen Serien für fünf Sekunden.
- Auf Smartphones füllen die Einstellungen den Platz zwischen Kopfbereich und Seriennavigation. Die Abschnitte „Serien anzeigen“, „Fortschrittsbalken“, „Backup“ und „Massenauswahl“ sind ausklappbar.
- Auf Geräten mit abgerundeten Displayecken oder einer Home-Leiste berücksichtigt die Fußleiste die vom Browser gemeldeten Sicherheitsabstände und lässt unten zusätzlichen Platz.
- Die Serienauswahl lässt sich nach Medienkategorie ändern und wird mit „Auswahl übernehmen“ gespeichert.
- Ab 20 % Scrollfortschritt erscheint über dem Menü ein Pfeil, der zum Seitenanfang zurückführt.
- Das Web-App-Manifest enthält gültige App-Icons für die Installation unter Android.

### Filter, Suche und Fortschritt

- „Noch nicht“ nennt jetzt den passenden Medienstatus, etwa „Noch nicht gehört“. Mit „Nicht in Besitz“ lassen sich fehlende Ausgaben anzeigen, und „Neueste zuerst“ kehrt die Folgenreihenfolge um.
- Auf schmalen Bildschirmen zeigt „Filter“ die Filter für fünf Sekunden in einer zweiten, seitlich wischbaren Zeile. Der Sortierschalter bleibt in der Hauptzeile. Passt das Suchfeld dort nicht hinein, öffnet eine Lupe die Suche darunter.
- Der Kopfbereich zeigt den Medienfortschritt und den Besitzstand für die aktuelle Serie und über alle sichtbaren Serien. Alle vier Balken lassen sich einzeln ein- oder ausblenden und gemeinsam mit „Auswahl übernehmen“ speichern.
- Mit der Massenauswahl lassen sich mehrere Ausgaben einer Serie auf einmal markieren. Sie akzeptiert Nummern und Bereiche wie `1, 3, 5-10`. Nach der Bestätigung speichert sie „In Besitz“, den passenden Medienstatus oder beides und zeigt eine Erfolgsmeldung ohne Konfetti.

### Serien und Katalog

- Zusätzlich zur Hörspiel-Hauptreihe lassen sich DiE Dr3i, Die drei ??? Kids und die Specials verfolgen.
- Die Filmrubrik enthält neue und alte Filme mit dem Status „Gesehen“. Exozet-Handyspiele und alte PC-Spiele haben den Status „Gespielt“.
- Bei Einträgen mit Metadaten öffnet ein Tipp auf das Cover eine Infokarte. Darin lassen sich weitere Cover durchblättern. Künftige Veröffentlichungen werden bei vorhandenem Tagesdatum gekennzeichnet.
- Der Buchkatalog enthält Klappentexte für 355 von 374 Büchern. Die verbleibenden 19 Einträge sind in [missing_texts](missing_texts) dokumentiert.
- Die neue Buchreihe „Sonderfälle“ umfasst acht Adventsfälle und vier weitere Sonderbände. Alle zwölf haben einen Klappentext und mindestens ein Buchcover.
- Für alle 109 Kids-Bücher sind Cover verfügbar. 100 fehlende Cover wurden aus dem Rocky-Beach-Archiv und sechs von Kosmos ergänzt. Für die Buch-Hauptreihe gibt es zusätzliche deutsche und US-Cover aus dem Rocky-Beach-Archiv.
- „Neue Videospiele“ ist wieder sichtbar und umfasst sieben Spiele. „Das Geheimnis der Toten“ steht als Spiel 1 unter „Sonstige Spiele“.
- Unter „Bücher“ gibt es die Reihe „Eschbach“.

### Daten und Technik

- Die App lädt beim Start einen kompakten Katalogindex. Vollständige Metadaten lädt sie beim Öffnen einer Infokarte nach.
- Separate Downloader aktualisieren Hörspielmetadaten, Cover, Buchdaten und Filmdaten. Der bisherige Workflow zum automatischen Cover-Download wurde entfernt.
- Die Herkunft der Daten und Cover ist in [sources.txt](sources.txt) und [book_sources.txt](book_sources.txt) dokumentiert.

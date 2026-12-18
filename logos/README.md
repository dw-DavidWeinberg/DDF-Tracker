# Reihenlogos

Lege für jede Reihe eine transparente WebP-Datei mit ihrem internen Schlüssel in diesen Ordner. Beispiele sind `mainaudio.webp`, `kidsaudio.webp` und `kidsaudiospecials.webp`. Die Schlüssel stehen unter `series[].key` in [data/series.json](../data/series.json).

Exportiere das Logo im Originalseitenverhältnis und schneide überflüssige transparente Ränder ab. Für ein breites Wortlogo eignen sich etwa 900 × 240 Pixel. Verlustfreies WebP erhält scharfe Kanten und Transparenz. Die App begrenzt das Logo auf 288 CSS-Pixel Breite und je nach Bildschirm auf 28 bis 40 CSS-Pixel Höhe. Sie passt es proportional in den verfügbaren Platz ein.

Bei fehlenden oder beschädigten Bildern zeigt die App den ausgeschriebenen Reihennamen.

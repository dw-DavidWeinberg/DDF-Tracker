
import json
import re
import time
import argparse
from pathlib import Path
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.request import Request, urlopen
from urllib.parse import urljoin, urlparse

# -----------------------------------------
# EINSTELLUNGEN
# -----------------------------------------

INDEX_URL = "https://dreimetadaten.de/"

BASE_DIR = Path(__file__).resolve().parent
TARGET_DIR = BASE_DIR / "data" / "mainaudio"

USER_AGENT = "DDF-Tracker-Metadata-Downloader/1.0"
TIMEOUT = 30


# -----------------------------------------
# HTTP-ABRUF
# -----------------------------------------

def fetch(url):

    request = Request(
        url,
        headers={"User-Agent": USER_AGENT}
    )

    with urlopen(request, timeout=TIMEOUT) as response:
        return response.read()



# -----------------------------------------
# SERIENÜBERSICHT AUS SERIE.JSON LADEN
# -----------------------------------------

SERIES_URL = "https://dreimetadaten.de/data/Serie.json"


def get_episodes():

    raw = fetch(SERIES_URL)

    data = json.loads(
        raw.decode("utf-8-sig")
    )

    if not isinstance(data, dict):
        raise ValueError("Ungültiges Format der Serienübersicht")

    series = data.get("serie")

    if not isinstance(series, list):
        raise ValueError(
            "In Serie.json wurde kein gültiges 'serie'-Array gefunden"
        )

    episodes = {}

    for entry in series:

        if not isinstance(entry, dict):
            continue

        number = entry.get("nummer")
        links = entry.get("links", {})

        if not isinstance(number, int):
            continue

        if not isinstance(links, dict):
            continue

        metadata_url = links.get("json")

        if not metadata_url:
            continue

        # HTTP-Links auf HTTPS umstellen
        metadata_url = metadata_url.replace(
            "http://",
            "https://",
            1
        )

        episodes[number] = metadata_url

    if not episodes:
        raise ValueError(
            "Die Serienübersicht wurde geladen, "
            "enthält aber keine gültigen Folgen."
        )

    return episodes



# -----------------------------------------
# METADATEN HERUNTERLADEN
# -----------------------------------------

def download_metadata(number, url):

    try:

        raw = fetch(url)

        metadata = json.loads(
            raw.decode("utf-8-sig")
        )

        if not isinstance(metadata, dict):
            raise ValueError("Ungültiges JSON-Format")

        if metadata.get("nummer") != number:
            raise ValueError("Folgenummer stimmt nicht überein")

        return metadata

    except Exception as error:

        print(f"  FEHLER: {error}")
        return None


# -----------------------------------------
# DATEIEN SICHER SPEICHERN
# -----------------------------------------

def save_json(path, data):

    temporary = path.with_suffix(".tmp")

    temporary.write_text(
        json.dumps(
            data,
            ensure_ascii=False,
            indent=2
        ),
        encoding="utf-8"
    )

    temporary.replace(path)


# -----------------------------------------
# HAUPTPROGRAMM
# -----------------------------------------

def main():

    parser = argparse.ArgumentParser(
        description="Lädt lokale Hörspiel-Metadaten."
    )

    parser.add_argument(
        "--from-number",
        type=int,
        default=1
    )

    parser.add_argument(
        "--to-number",
        type=int,
        default=None
    )

    parser.add_argument(
        "--all",
        action="store_true",
        help="Alle Folgen neu herunterladen (überschreibt den Standardmodus)."
    )

    args = parser.parse_args()

    TARGET_DIR.mkdir(
        parents=True,
        exist_ok=True
    )

    print()
    print("====================================")
    print(" DIE DREI ??? METADATA DOWNLOADER")
    print("====================================")
    print()

    try:

        episodes = get_episodes()

    except Exception as error:

        print("Fehler beim Abruf der Serienübersicht:")
        print(error)
        return 1

    if args.to_number is not None:
        episodes = {
            n: url for n, url in episodes.items()
            if n <= args.to_number
        }

    episodes = {
        n: url for n, url in episodes.items()
        if n >= args.from_number
    }

    print(f"{len(episodes)} Folgen gefunden.")
    print()

    # Bestehenden Index laden, damit bei einem
    # vorübergehenden Fehler alte Daten erhalten bleiben.

    index_path = TARGET_DIR / "index.json"

    index = {}

    if index_path.exists():

        try:
            index = json.loads(
                index_path.read_text(encoding="utf-8")
            )

        except Exception:
            index = {}

    all_metadata = index.get("episodes", {})

    successful = 0
    failed = 0
    skipped = 0

    # Die sieben höchsten Folgenummern werden bei jedem Lauf aktualisiert.
    # Alle anderen Folgen werden nur geladen, wenn ihre Datei noch fehlt.
    latest_numbers = set(sorted(episodes)[-7:])

    for number in sorted(episodes):

        filename = f"{number}.json"
        episode_path = TARGET_DIR / filename
        should_update = args.all or number in latest_numbers

        if episode_path.exists() and not should_update:
            # Bestehende Datei nicht erneut herunterladen. Falls der
            # Gesamtindex den Eintrag noch nicht enthält, lokal einlesen.
            if str(number) not in all_metadata:
                try:
                    local_metadata = json.loads(
                        episode_path.read_text(encoding="utf-8")
                    )
                    if isinstance(local_metadata, dict):
                        all_metadata[str(number)] = local_metadata
                except Exception as error:
                    print(f"Folge {number}: lokale Datei nicht lesbar: {error}")
                    failed += 1
                    continue

            skipped += 1
            print(f"Folge {number}: übersprungen (Datei existiert bereits).")
            continue

        print(f"Folge {number}:")

        metadata = download_metadata(
            number,
            episodes[number]
        )

        if metadata is None:
            failed += 1
            print("  Alte lokale Daten bleiben erhalten.")
            continue

        # Einzelne JSON-Datei speichern
        save_json(
            episode_path,
            metadata
        )

        # Gleichzeitig im Gesamtindex aktualisieren
        all_metadata[str(number)] = metadata

        print(f"  OK: {filename}")

        if metadata.get("unvollständig"):
            print("  Hinweis: Metadaten noch unvollständig.")

        successful += 1

        # Server nicht unnötig belasten
        time.sleep(0.2)

    # Gesamtindex aktualisieren
    index = {
        "updatedAt": datetime.now(
            timezone.utc
        ).isoformat(),
        "episodes": all_metadata
    }

    save_json(index_path, index)

    print()
    print("====================================")
    print(" FERTIG!")
    print("====================================")
    print(f"Aktualisiert: {successful}")
    print(f"Übersprungen: {skipped}")
    print(f"Fehler:       {failed}")
    print(f"Gespeichert:  {len(all_metadata)}")
    print()
    print(f"Ziel: {TARGET_DIR}")
    print("Gesamtdatei: index.json")
    print()
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

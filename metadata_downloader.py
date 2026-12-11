
import json
import re
import time
import argparse
from dataclasses import dataclass
from pathlib import PurePosixPath
from datetime import datetime, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlsplit

from catalog_index import write_catalog_index
from project_files import DATA_DIR, save_json, write_lock

# -----------------------------------------
# EINSTELLUNGEN
# -----------------------------------------

@dataclass(frozen=True)
class Series:
    title: str
    directory: str
    catalog_url: str
    catalog_key: str
    specials: tuple[tuple[str, str], ...] = ()
    include_unnumbered: bool = False
    only_unnumbered: bool = False


SERIES = {
    "mainaudio": Series(
        "Die drei ???", "mainaudio", "https://dreimetadaten.de/data/Serie.json", "serie"
    ),
    "diedr3i": Series(
        "Die Dr3i", "diedr3i", "https://dreimetadaten.de/data/DiE_DR3i.json",
        "die_dr3i", (("hotel-luxury-end", "Hotel Luxury End"),)
    ),
    "kidsaudio": Series(
        "Die Drei ??? Kids",
        "kidsaudio",
        "https://dreimetadaten.de/data/Kids.json",
        "kids",
    ),
    "kidsaudiospecials": Series(
        "Die drei ??? Kids – Sonderfolgen", "kidsaudiospecials",
        "https://dreimetadaten.de/data/Kids.json", "kids",
        include_unnumbered=True, only_unnumbered=True,
    ),
    "specials": Series(
        "Specials", "specials", "https://dreimetadaten.de/data/Spezial.json",
        "spezial", include_unnumbered=True
    ),
}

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
# SERIENÜBERSICHT LADEN
# -----------------------------------------

def get_metadata_url(entry):
    links = entry.get("links")
    url = links.get("json") if isinstance(links, dict) else None
    if not isinstance(url, str) or not url:
        return None
    return "https://" + url[len("http://"):] if url.startswith("http://") else url


def get_episode_key(entry, series):
    number = entry.get("nummer")
    if type(number) is int and number > 0:
        return None if series.only_unnumbered else number
    title = entry.get("titel")
    if number is not None or not isinstance(title, str) or not title.strip():
        return None

    for key, special_title in series.specials:
        if title == special_title:
            return key

    if series.include_unnumbered:
        url = get_metadata_url(entry)
        if not url:
            return None
        path = PurePosixPath(urlsplit(url).path)
        slug = re.sub(r"-+", "-", path.parent.name.lower())
        if (path.name == "metadata.json" and not slug.isdecimal()
                and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug)):
            return slug
    return None


def load_catalog(series):
    return json.loads(fetch(series.catalog_url).decode("utf-8-sig"))


def get_episodes(series, data=None):
    if data is None:
        data = load_catalog(series)

    if not isinstance(data, dict):
        raise ValueError("Ungültiges Format der Serienübersicht")

    entries = data.get(series.catalog_key)

    if not isinstance(entries, list):
        raise ValueError(
            f"Kein gültiges Array '{series.catalog_key}' in der Serienübersicht"
        )

    episodes = {}

    for entry in entries:

        if not isinstance(entry, dict):
            continue

        key = get_episode_key(entry, series)
        metadata_url = get_metadata_url(entry)
        if key is None or metadata_url is None:
            if series.only_unnumbered and entry.get("nummer") is None:
                print(f"Kids-Sonderfolge ohne gültige Metadatenkennung: {entry.get('titel')!r}")
            continue

        if series.include_unnumbered and key in episodes and episodes[key] != metadata_url:
            raise ValueError(f"Mehrere Folgen verwenden denselben Schlüssel: {key}")
        episodes[key] = metadata_url

    if not episodes:
        raise ValueError(
            "Die Serienübersicht wurde geladen, "
            "enthält aber keine gültigen Folgen."
        )

    return episodes



# -----------------------------------------
# METADATEN HERUNTERLADEN
# -----------------------------------------

def validate_metadata(metadata, key, series):
    if not isinstance(metadata, dict):
        raise ValueError("Ungültiges JSON-Format")
    if get_episode_key(metadata, series) != key:
        raise ValueError("Folgenkennung stimmt nicht überein")


def download_metadata(key, url, series):

    try:

        raw = fetch(url)

        metadata = json.loads(
            raw.decode("utf-8-sig")
        )

        validate_metadata(metadata, key, series)

        return metadata

    except Exception as error:

        print(f"  FEHLER: {error}")
        return None


# -----------------------------------------
# HAUPTPROGRAMM
# -----------------------------------------

def add_series_arguments(parser, selection=None):
    (selection or parser).add_argument(
        "--series",
        choices=SERIES,
        help="Serie direkt wählen und die interaktive Auswahl überspringen."
    )

    parser.add_argument(
        "--from-number",
        type=int,
        help="Erste Folgenummer. Nummernfilter beschränken den Abruf auf nummerierte Folgen."
    )

    parser.add_argument(
        "--to-number",
        type=int,
        default=None
    )


def select_series(key):
    if key is not None:
        return SERIES[key]

    options = {str(number): series for number, series in enumerate(SERIES.values(), 1)}
    for choice, series in options.items():
        print(f"{choice}. {series.title}")
    while True:
        try:
            choice = input("Welche Serie soll geladen werden? ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nKeine Serie ausgewählt. Für Aufrufe ohne Eingabe --series verwenden.")
            return None
        if choice in options:
            return options[choice]
        print("Bitte eine der angezeigten Nummern eingeben.")


def select_episodes(episodes, from_number, to_number):
    if from_number is not None or to_number is not None:
        episodes = {
            n: url for n, url in episodes.items()
            if isinstance(n, int)
            and (from_number is None or n >= from_number)
            and (to_number is None or n <= to_number)
        }
    return dict(sorted(episodes.items(), key=lambda item: (isinstance(item[0], str), item[0])))


def main():
    parser = argparse.ArgumentParser(description="Lädt lokale Hörspiel-Metadaten.")
    selection = parser.add_mutually_exclusive_group()
    add_series_arguments(parser, selection=selection)
    selection.add_argument(
        "--kids", action="store_true",
        help="Kids-Hauptreihe und Sonderfolgen aus einem gemeinsamen Abruf aktualisieren."
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Alle Folgen neu herunterladen (überschreibt den Standardmodus)."
    )
    args = parser.parse_args()
    selected = (SERIES["kidsaudio"], SERIES["kidsaudiospecials"]) if args.kids else (
        select_series(args.series),
    )
    if selected[0] is None:
        return 1

    try:
        catalog = load_catalog(selected[0]) if args.kids else None
        result = 0
        for series in selected:
            target_dir = DATA_DIR / series.directory
            with write_lock(target_dir):
                result |= update_series(series, args, target_dir, catalog)
        write_catalog_index(DATA_DIR)
        return result
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Fehler beim Aktualisieren: {error}")
        return 1


def update_series(series, args, target_dir, catalog=None):
    special_titles = dict(series.specials)
    target_dir.mkdir(
        parents=True,
        exist_ok=True
    )

    print()
    print("====================================")
    print(f" METADATEN-DOWNLOADER – {series.title}")
    print("====================================")
    print()

    try:

        episodes = get_episodes(series, catalog)

    except Exception as error:

        print("Fehler beim Abruf der Serienübersicht:")
        print(error)
        return 1

    episodes = select_episodes(episodes, args.from_number, args.to_number)

    print(f"{len(episodes)} Folgen gefunden.")
    print()

    # Bestehenden Index laden, damit bei einem
    # vorübergehenden Fehler alte Daten erhalten bleiben.

    index_path = target_dir / "index.json"

    index = {}

    if index_path.exists():

        try:
            saved_index = json.loads(
                index_path.read_text(encoding="utf-8")
            )
            if not isinstance(saved_index, dict) or not isinstance(
                saved_index.get("episodes"), dict
            ):
                raise ValueError("Ungültiges Format des Gesamtindex")
            index = saved_index
        except (OSError, ValueError) as error:
            print(f"Gesamtindex wird aus lokalen Dateien wiederhergestellt: {error}")

    all_metadata = dict(index.get("episodes", {}))
    # Einzeldateien können nach einem abgebrochenen Lauf neuer als der Index sein.
    local_keys = set()
    for episode_path in target_dir.glob("*.json"):
        stem = episode_path.stem
        if stem.isascii() and stem.isdecimal() and not stem.startswith("0"):
            key = int(stem)
        elif stem in special_titles or (series.include_unnumbered and episode_path != index_path):
            key = stem
        else:
            continue
        try:
            local_metadata = json.loads(episode_path.read_text(encoding="utf-8"))
            validate_metadata(local_metadata, key, series)
        except (OSError, ValueError) as error:
            print(f"Folge {key}: lokale Datei nicht lesbar: {error}")
            continue
        all_metadata[stem] = local_metadata
        local_keys.add(key)

    successful = 0
    failed = 0
    skipped = 0

    # Die sieben höchsten Folgenummern werden bei jedem Lauf aktualisiert.
    # Ältere Folgen und Sonderfolgen werden bei Bedarf oder mit --all geladen.
    numbers = [key for key in episodes if isinstance(key, int)]
    latest_numbers = set(numbers[-7:])

    for key in episodes:

        filename = f"{key}.json"
        episode_path = target_dir / filename
        label = special_titles.get(key, f"Folge {key}" if isinstance(key, int) else key)
        should_update = args.all or key in latest_numbers

        if key in local_keys and not should_update:
            skipped += 1
            print(f"{label}: übersprungen (Datei existiert bereits).")
            continue

        print(f"{label}:")

        metadata = download_metadata(
            key,
            episodes[key],
            series
        )

        if metadata is None:
            failed += 1
            print("  Alte lokale Daten bleiben erhalten.")
            continue

        # Einzelne JSON-Datei speichern
        if key not in local_keys or all_metadata.get(str(key)) != metadata:
            save_json(episode_path, metadata)

        # Gleichzeitig im Gesamtindex aktualisieren
        all_metadata[str(key)] = metadata

        print(f"  OK: {filename}")

        if metadata.get("unvollständig"):
            print("  Hinweis: Metadaten noch unvollständig.")

        successful += 1

        # Server nicht unnötig belasten
        time.sleep(0.2)

    if all_metadata != index.get("episodes"):
        save_json(index_path, {
            "updatedAt": datetime.now(timezone.utc).isoformat(),
            "episodes": all_metadata,
        })

    print()
    print("====================================")
    print(" FERTIG!")
    print("====================================")
    print(f"Aktualisiert: {successful}")
    print(f"Übersprungen: {skipped}")
    print(f"Fehler:       {failed}")
    print(f"Gespeichert:  {len(all_metadata)}")
    print()
    print(f"Ziel: {target_dir}")
    print("Gesamtdatei: index.json")
    print()
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

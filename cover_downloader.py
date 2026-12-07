import argparse
import time
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from catalog_index import write_catalog_index
from metadata_downloader import (
    TIMEOUT,
    add_series_arguments,
    download_metadata,
    get_episodes,
    select_episodes,
    select_series,
)
from project_files import COVER_EXTENSIONS, COVERS_DIR, DATA_DIR, write_lock

USER_AGENT = "DDF-Tracker-CoverDownloader/1.0"
COVER_FIELDS = ("cover", "cover_dreimetadaten", "cover_dreifragezeichen", "cover_itunes")


def get_cover_urls(metadata):
    links = metadata.get("links")
    if not isinstance(links, dict):
        return

    seen = set()
    for field in COVER_FIELDS:
        url = links.get(field)
        if not isinstance(url, str):
            continue
        if url.startswith("http://"):
            url = "https://" + url[len("http://"):]
        try:
            address = urlsplit(url)
        except ValueError:
            continue
        if address.scheme == "https" and address.hostname and url not in seen:
            seen.add(url)
            yield url


def get_image_extension(data):
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "webp"
    return None


def download_cover(target_dir, key, urls, existing):
    for url in urls:
        try:
            request = Request(url, headers={"User-Agent": USER_AGENT})
            with urlopen(request, timeout=TIMEOUT) as response:
                data = response.read()
        except (URLError, OSError, ValueError) as error:
            print(f"  Coverquelle fehlgeschlagen: {error}")
            continue

        extension = get_image_extension(data)
        if extension is None:
            print(f"  Kein unterstütztes Bildformat von {url}")
            continue

        destination = target_dir / f"{key}.{extension}"
        with NamedTemporaryFile(dir=target_dir, delete=False) as temporary:
            temporary_path = Path(temporary.name)
            try:
                temporary.write(data)
                temporary.close()
                temporary_path.replace(destination)
            finally:
                temporary_path.unlink(missing_ok=True)

        # Nach einem Formatwechsel soll das Frontend nur das aktuelle Cover finden.
        for previous in existing:
            if previous != destination:
                previous.unlink(missing_ok=True)

        print(f"  OK: {destination.name} ({len(data) // 1024} KB)")
        return True

    return False


def main():
    parser = argparse.ArgumentParser(description="Lädt Cover zu Hörspielen.")
    add_series_arguments(parser)
    parser.add_argument(
        "--force", "--all", action="store_true",
        help="Vorhandene Cover erneut herunterladen."
    )
    args = parser.parse_args()
    series = select_series(args.series)
    if series is None:
        return 1

    try:
        with write_lock(DATA_DIR / series.directory):
            result = update_covers(series, args)
        write_catalog_index(DATA_DIR, COVERS_DIR)
        return result
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Fehler beim Aktualisieren: {error}")
        return 1


def update_covers(series, args):
    try:
        episodes = get_episodes(series)
    except (OSError, ValueError) as error:
        print(f"Fehler beim Laden der Folgenübersicht: {error}")
        return 1

    episodes = select_episodes(episodes, args.from_number, args.to_number)
    target_dir = COVERS_DIR / series.directory
    target_dir.mkdir(parents=True, exist_ok=True)
    special_titles = dict(series.specials)

    print(f"Cover-Downloader – {series.title}")
    print(f"{len(episodes)} Folgen in der Übersicht gefunden.")
    downloaded = skipped = missing = failed = 0

    for key, metadata_url in episodes.items():
        label = special_titles.get(key, f"Folge {key}" if isinstance(key, int) else key)
        print(f"\n{label}:")
        existing = [
            path for extension in COVER_EXTENSIONS
            if (path := target_dir / f"{key}.{extension}").is_file()
        ]
        if existing and not args.force:
            print(f"  Übersprungen: {existing[0].name} (bereits vorhanden)")
            skipped += 1
            continue

        metadata = download_metadata(key, metadata_url, series)
        if metadata is None:
            failed += 1
            continue

        urls = list(get_cover_urls(metadata))
        if not urls:
            print("  Kein Cover in den Metadaten vorhanden.")
            missing += 1
            continue

        try:
            if download_cover(target_dir, key, urls, existing):
                downloaded += 1
            else:
                print("  Keine der Coverquellen lieferte ein gültiges Bild.")
                failed += 1
        except OSError as error:
            print(f"  Cover konnte nicht gespeichert werden: {error}")
            failed += 1
        time.sleep(0.2)

    print(f"\nHeruntergeladen: {downloaded}")
    print(f"Übersprungen:    {skipped}")
    print(f"Ohne Coverlink:  {missing}")
    print(f"Fehler:          {failed}")
    print(f"Speicherort:     {target_dir}")
    return 1 if failed or missing else 0


if __name__ == "__main__":
    raise SystemExit(main())

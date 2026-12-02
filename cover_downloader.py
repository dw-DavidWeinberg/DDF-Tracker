
import argparse
import json
import re
import sys
import time
import mimetypes
import urllib.request
import urllib.error
from pathlib import Path
from urllib.parse import urljoin, urlparse

# --------------------------------------------------
# EINSTELLUNGEN
# --------------------------------------------------

INDEX_URL = "https://dreimetadaten.de/index.html"

TARGET_DIR = Path(__file__).resolve().parent / "covers" / "mainaudio"

USER_AGENT = "DDF-Tracker-CoverDownloader/1.0"

TIMEOUT = 30

# Bevorzugte Reihenfolge der Coverquellen
COVER_FIELDS = [
    "cover",
    "cover_dreimetadaten",
    "cover_dreifragezeichen",
    "cover_itunes"
]


# --------------------------------------------------
# HTTP-ABRUF
# --------------------------------------------------

def fetch(url):

    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT}
    )

    with urllib.request.urlopen(
        request,
        timeout=TIMEOUT
    ) as response:

        return response.read(), response.headers


# --------------------------------------------------
# FOLGEN AUS DER ÜBERSICHT ERMITTELN
# --------------------------------------------------

def get_episode_numbers():

    html, _ = fetch(INDEX_URL)

    content = html.decode("utf-8", errors="replace")

    pattern = (
        r'href=["\']([^"\']*'
        r'data/Serie/(\d+)/metadata\.json)["\']'
    )

    matches = re.findall(pattern, content)

    episodes = {}

    for href, number in matches:

        episodes[int(number)] = urljoin(
            INDEX_URL,
            href
        )

    return episodes


# --------------------------------------------------
# METADATEN ABRUFEN
# --------------------------------------------------

def get_metadata(url):

    data, _ = fetch(url)

    return json.loads(data.decode("utf-8"))


# --------------------------------------------------
# VORHANDENES COVER PRÜFEN
# --------------------------------------------------

def existing_cover(number):

    for extension in ["jpg", "jpeg", "png", "webp"]:

        path = TARGET_DIR / f"{number}.{extension}"

        if path.is_file():
            return path

    return None


# --------------------------------------------------
# COVER-URL ERMITTELN
# --------------------------------------------------

def get_cover_url(metadata):

    links = metadata.get("links", {})

    for field in COVER_FIELDS:

        url = links.get(field)

        if url:
            return url

    return None


# --------------------------------------------------
# BILDFORMAT ERKENNEN
# --------------------------------------------------

def get_image_extension(data, content_type):

    # JPEG
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"

    # PNG
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"

    # WEBP
    if (
        len(data) >= 12
        and data[:4] == b"RIFF"
        and data[8:12] == b"WEBP"
    ):
        return "webp"

    return None


# --------------------------------------------------
# COVER HERUNTERLADEN
# --------------------------------------------------

def download_cover(number, url):

    try:

        data, headers = fetch(url)

        extension = get_image_extension(
            data,
            headers.get("Content-Type", "")
        )

        if not extension:

            print(
                f"  FEHLER: Kein gültiges Bild für Folge {number}"
            )

            return False

        destination = TARGET_DIR / (
            f"{number}.{extension}"
        )

        destination.write_bytes(data)

        print(
            f"  OK: {destination.name} "
            f"({len(data) // 1024} KB)"
        )

        return True

    except Exception as error:

        print(
            f"  FEHLER bei Folge {number}: {error}"
        )

        return False


# --------------------------------------------------
# HAUPTPROGRAMM
# --------------------------------------------------

def main():

    parser = argparse.ArgumentParser(
        description="Lädt fehlende Die drei ??? Hörspiel-Cover."
    )

    parser.add_argument(
        "--force",
        action="store_true",
        help="Vorhandene Cover erneut herunterladen."
    )

    args = parser.parse_args()

    TARGET_DIR.mkdir(
        parents=True,
        exist_ok=True
    )

    print()
    print("====================================")
    print(" DIE DREI ??? COVER DOWNLOADER")
    print("====================================")
    print()

    try:

        episodes = get_episode_numbers()

    except Exception as error:

        print(f"Fehler beim Laden der Folgenübersicht: {error}")
        return 1

    print(
        f"{len(episodes)} Folgen in der Übersicht gefunden."
    )

    downloaded = 0
    skipped = 0
    failed = 0

    for number in sorted(episodes):

        print(f"\nFolge {number}:")

        if not args.force:

            existing = existing_cover(number)

            if existing:

                print(
                    f"  Übersprungen: {existing.name} "
                    "(bereits vorhanden)"
                )

                skipped += 1
                continue

        try:

            metadata = get_metadata(
                episodes[number]
            )

            cover_url = get_cover_url(metadata)

            if not cover_url:

                print("  Kein Cover in den Metadaten vorhanden.")

                failed += 1
                continue

            if download_cover(number, cover_url):

                downloaded += 1
                time.sleep(0.2)

            else:

                failed += 1

        except Exception as error:

            print(f"  Fehler: {error}")
            failed += 1

    print()
    print("====================================")
    print(" FERTIG!")
    print("====================================")
    print(f"Heruntergeladen: {downloaded}")
    print(f"Übersprungen:    {skipped}")
    print(f"Fehler:          {failed}")
    print()
    print(f"Speicherort: {TARGET_DIR}")
    print()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

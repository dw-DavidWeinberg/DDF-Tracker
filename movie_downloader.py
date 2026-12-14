import argparse
import json
import os
import re
import sys
import warnings
from datetime import date, datetime, timezone
from getpass import GetPassWarning, getpass
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from catalog_index import write_catalog_index
from cover_downloader import download_cover
from metadata_downloader import TIMEOUT
from project_files import COVER_EXTENSIONS, COVERS_DIR, DATA_DIR, save_json, write_lock

TMDB_API = "https://api.themoviedb.org/3"
TMDB_MOVIE = "https://www.themoviedb.org/movie/{}"
TMDB_POSTERS = "https://image.tmdb.org/t/p/w500"


def tmdb_movie(tmdb_id, api_key):
    query = urlencode({"api_key": api_key, "language": "de-DE", "append_to_response": "credits"})
    request = Request(f"{TMDB_API}/movie/{tmdb_id}?{query}", headers={
        "User-Agent": "DDF-Tracker-MovieDownloader/1.0",
        "Accept": "application/json",
    })
    try:
        with urlopen(request, timeout=TIMEOUT) as response:
            movie = json.load(response)
    except HTTPError as error:
        if error.code == 401:
            raise ValueError("TMDB hat den API-Schlüssel abgelehnt (HTTP 401).") from None
        raise ValueError(f"TMDB-Abruf fehlgeschlagen (HTTP {error.code}).") from None
    except (OSError, ValueError):
        raise ValueError("TMDB-Antwort konnte nicht gelesen werden.") from None

    if not isinstance(movie, dict) or movie.get("id") != tmdb_id:
        raise ValueError("TMDB lieferte eine abweichende Film-ID.")

    credits = movie.get("credits") or {}
    crew = credits.get("crew") or []
    directors = [person["name"] for person in crew if person.get("job") == "Director" and person.get("name")]
    writers = [person["name"] for person in crew if person.get("job") in {"Writer", "Screenplay"} and person.get("name")]
    cast = [
        {"name": person["name"], "rolle": person.get("character") or ""}
        for person in credits.get("cast") or [] if person.get("name")
    ]
    fields = {
        "originaltitel": movie.get("original_title"),
        "beschreibung": movie.get("overview"),
        "genres": [genre["name"] for genre in movie.get("genres") or [] if genre.get("name")],
        "regie": ", ".join(dict.fromkeys(directors)),
        "drehbuch": ", ".join(dict.fromkeys(writers)),
        "besetzung": cast,
    }
    release = movie.get("release_date") or ""
    if isinstance(release, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", release):
        try:
            release_date = date.fromisoformat(release)
        except ValueError:
            pass
        else:
            fields["veröffentlichungsdatum"] = release_date.isoformat()
            fields["erscheinungsjahr"] = release_date.year
    runtime = movie.get("runtime")
    if type(runtime) is int and runtime > 0:
        fields["gesamtdauer"] = runtime * 60000
    poster_path = movie.get("poster_path") or ""
    poster = TMDB_POSTERS + poster_path if re.fullmatch(r"/[\w-]+\.(jpg|png|webp)", poster_path) else None
    return {key: value for key, value in fields.items() if value}, poster


def update_series(series, titles, force, api_key):
    target_dir = DATA_DIR / series["key"]
    cover_dir = COVERS_DIR / series["key"]
    target_dir.mkdir(parents=True, exist_ok=True)
    cover_dir.mkdir(parents=True, exist_ok=True)
    failures = 0
    index_path = target_dir / "index.json"
    saved_entries = {}
    if index_path.is_file():
        try:
            saved_index = json.loads(index_path.read_text(encoding="utf-8"))
            saved_entries = saved_index["episodes"]
            if not isinstance(saved_entries, dict):
                raise ValueError("Ungültige Einträge im Gesamtindex")
        except (OSError, ValueError, TypeError, KeyError) as error:
            print(f"  Lokaler Index nicht lesbar: {error}")
            saved_entries = {}

    entries = dict(saved_entries)
    for key, tmdb_id in series.get("tmdbIds", {}).items():
        metadata_path = target_dir / f"{key}.json"
        title = titles[key]
        print(f"\n{series['label']} · {title} (TMDB {tmdb_id})")
        previous = {}
        saved = saved_entries.get(key)
        if isinstance(saved, dict) and saved.get("ids", {}).get("tmdb") == tmdb_id:
            previous = saved
        valid_file = False
        if metadata_path.is_file():
            try:
                saved = json.loads(metadata_path.read_text(encoding="utf-8"))
                if saved.get("ids", {}).get("tmdb") == tmdb_id:
                    previous = saved
                    valid_file = True
            except (OSError, ValueError, AttributeError) as error:
                print(f"  Lokale Metadaten nicht lesbar: {error}")
        try:
            details, poster = tmdb_movie(tmdb_id, api_key)
        except ValueError as error:
            print(f"  FEHLER: {error}")
            if previous:
                if not valid_file:
                    save_json(metadata_path, previous)
                entries[key] = previous
            failures += 1
            continue

        links = {**previous.get("links", {}), "tmdb": TMDB_MOVIE.format(tmdb_id)}
        existing = [cover for extension in COVER_EXTENSIONS
                    if (cover := cover_dir / f"{key}.{extension}").is_file()]
        if poster:
            try:
                cover_ok = not force and links.get("cover") == poster and bool(existing)
                if not cover_ok:
                    cover_ok = download_cover(cover_dir, key, [poster], existing)
            except OSError as error:
                print(f"  Cover konnte nicht gespeichert werden: {error}")
                cover_ok = False
            if cover_ok:
                links["cover"] = poster
            else:
                print("  FEHLER: TMDB-Poster konnte nicht geladen werden.")
                failures += 1
        elif not existing:
            print("  TMDB liefert für diesen Film kein Poster.")

        metadata = {
            **previous, **details, "nummer": int(key), "titel": title,
            "ids": {**previous.get("ids", {}), "tmdb": tmdb_id}, "links": links,
        }
        save_json(metadata_path, metadata)
        entries[key] = metadata

    if entries != saved_entries:
        save_json(index_path, {
            "updatedAt": datetime.now(timezone.utc).isoformat(),
            "episodes": entries,
        })
    return failures


def get_tmdb_api_key():
    key = os.environ.get("TMDB_API_KEY", "").strip()
    if key:
        return key
    if not sys.stdin.isatty():
        return None

    with warnings.catch_warnings():
        warnings.simplefilter("error", GetPassWarning)
        try:
            return getpass("TMDB API Key: ").strip() or None
        except GetPassWarning:
            print("Verdeckte Eingabe nicht verfügbar.")
            return None


def main():
    catalog = json.loads((DATA_DIR / "series.json").read_text(encoding="utf-8"))
    series = {item["key"]: item for item in catalog["series"] if item.get("mediaType") == "movie"}
    parser = argparse.ArgumentParser(description="Lädt Filmdaten und Poster von TMDB.")
    parser.add_argument("--series", choices=series, help="Nur diese Filmserie aktualisieren.")
    parser.add_argument("--force", action="store_true", help="Vorhandene Poster erneut herunterladen.")
    args = parser.parse_args()
    try:
        api_key = get_tmdb_api_key()
    except (EOFError, KeyboardInterrupt):
        print("\nSchlüsseleingabe abgebrochen.")
        return 1
    if not api_key:
        print("TMDB_API_KEY fehlt. Starte den Downloader im Terminal oder setze die Umgebungsvariable.")
        return 1

    keys = [args.series] if args.series else series
    failures = 0
    for key in keys:
        try:
            with write_lock(DATA_DIR / key):
                failures += update_series(series[key], catalog["titles"][key], args.force, api_key)
        except (OSError, ValueError, RuntimeError) as error:
            print(f"Fehler beim Aktualisieren von {key}: {error}")
            failures += 1
    try:
        write_catalog_index(DATA_DIR, COVERS_DIR)
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Katalogindex konnte nicht aktualisiert werden: {error}")
        failures += 1
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())

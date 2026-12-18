"""Local editor for the tracker catalogue. Run with python catalog_editor.py."""

import argparse
import hashlib
import json
import re
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from catalog_index import write_catalog_index
from project_files import COVERS_DIR, DATA_DIR, ROOT, save_json, write_lock

ASSETS = ROOT / "tools" / "editor"
KEY = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
NUMBER = re.compile(r"[1-9][0-9]*")
MAX_NUMBER = 9_007_199_254_740_991
GAME_LINKS = {"steam": "Steam", "googlePlay": "Google Play", "appStore": "Apple App Store",
              "manufacturer": "Herstellerseite"}
MEDIA = {
    "books": ("book", "📖"), "graphic": ("book", "🎨"), "audio": ("audio", "🎧"),
    "games": ("game", "🎮"), "movies": ("movie", "🎬"),
}
BASE_FIELDS = {"originaltitel": "", "veröffentlichungsdatum": "", "beschreibung": "", "links": {"cover": ""}}
TYPE_FIELDS = {
    "book": {"autor": "", "klappentext": "", "erscheinungsjahr": 0, "übersetzt_von": "",
             "deutsche_ersterscheinung": ""},
    "audio": {"autor": "", "hörspielskriptautor": "", "kurzbeschreibung": "", "gesamtbeschreibung": "",
              "gesamtdauer": 0, "kapitel": [], "sprechrollen": [], "unvollständig": False,
              "links": {"spotify": ""}},
    "movie": {"regie": "", "drehbuch": "", "besetzung": [], "genres": [], "erscheinungsjahr": 0,
              "gesamtdauer": 0, "ids": {"tmdb": 0}, "links": {"tmdb": ""}},
    "game": {"entwickler": "", "publisher": "", "plattformen": [],
             "links": dict.fromkeys(GAME_LINKS, "")},
}
LABELS = {
    **GAME_LINKS, "originaltitel": "Originaltitel", "veröffentlichungsdatum": "Veröffentlichungsdatum",
    "übersetzt_von": "Übersetzt von", "deutsche_ersterscheinung": "Deutsche Ersterscheinung",
    "hörspielskriptautor": "Hörspielskript", "gesamtbeschreibung": "Gesamtbeschreibung",
    "kurzbeschreibung": "Kurzbeschreibung", "metabeschreibung": "Metabeschreibung",
    "gesamtdauer": "Laufzeit in Millisekunden", "cover_archiv": "Coverarchiv",
    "cover": "Cover-URL", "tmdb": "TMDB", "spotify": "Spotify",
}
PARAGRAPHS = {"beschreibung", "gesamtbeschreibung", "kurzbeschreibung", "metabeschreibung", "klappentext"}


def read_json(path, default=None):
    if default is not None and not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def field_definitions(category, records):
    types = {}
    groups = {"ids", "links"}
    for record in [BASE_FIELDS, TYPE_FIELDS[MEDIA[category][0]], *records]:
        for key, value in record.items():
            if key in {"titel", "nummer"}:
                continue
            fields = value.items() if key in groups and isinstance(value, dict) else [(key, value)]
            for name, sample in fields:
                group = key if key in groups and isinstance(value, dict) else ""
                kinds = types.setdefault((group, name), set())
                if sample is not None:
                    kinds.add(type(sample))
    definitions = []
    for (group, name), kinds in types.items():
        kind = {str: "text", int: "number", float: "number", bool: "boolean"}.get(
            next(iter(kinds)) if len(kinds) == 1 else None, "json" if kinds else "text")
        if group == "links" and kind == "text":
            kind = "url"
        elif not group and name in PARAGRAPHS and kind == "text":
            kind = "textarea"
        fallback = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name).replace("_", " ")
        definitions.append({"group": group, "key": name, "kind": kind, "label": LABELS.get(
            name, fallback[:1].upper() + fallback[1:])})
    return definitions


def validate_key(key, label):
    if not isinstance(key, str) or not KEY.fullmatch(key) or len(key) > 80 or key in {
        "index", "series", "catalog-index", "constructor", "prototype"
    }:
        raise ValueError(f"{label}: Bitte Kleinbuchstaben, Zahlen und Bindestriche verwenden.")
    if key.isascii() and key.isdecimal() and (not NUMBER.fullmatch(key) or int(key) > MAX_NUMBER):
        raise ValueError(f"{label}: Nummern müssen positiv sein und dürfen keine führende Null haben.")
    return key


def revision(entry):
    return hashlib.sha256(json.dumps(entry, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


class CatalogueEditor:
    def __init__(self, data_dir=DATA_DIR, covers_dir=COVERS_DIR):
        self.data_dir = data_dir
        self.covers_dir = covers_dir
        self.series_path = data_dir / "series.json"

    def catalog(self):
        return read_json(self.series_path)

    def series_entries(self, series_key):
        path = self.data_dir / series_key / "index.json"
        return read_json(path, {"episodes": {}})["episodes"]

    def series_info(self, series_key):
        series_key = validate_key(series_key, "Reihenschlüssel")
        catalog = self.catalog()
        series = next((item for item in catalog["series"] if item["key"] == series_key), None)
        if series is None:
            raise ValueError("Diese Reihe existiert nicht.")
        titles = catalog["titles"][series_key]
        entries = self.series_entries(series_key)
        labels = {**titles, **{key: entry.get("titel") or titles.get(key) or key
                               for key, entry in entries.items()}}
        return {
            "entries": labels,
            "fields": field_definitions(series["category"], list(entries.values())),
            "nextNumber": max((int(key) for key in labels if NUMBER.fullmatch(key)), default=0) + 1,
            "unnumbered": series_key == "kidsaudiospecials" or bool(labels) and not any(
                NUMBER.fullmatch(key) for key in labels),
        }

    def get_entry(self, series_key, key):
        series_key = validate_key(series_key, "Reihenschlüssel")
        key = validate_key(key, "Eintragsschlüssel")
        catalog = self.catalog()
        series = next((item for item in catalog["series"] if item["key"] == series_key), None)
        if series is None:
            raise ValueError("Diese Reihe existiert nicht.")
        entry = self.entry_data(catalog, series_key, key, self.series_entries(series_key))
        if entry is None:
            raise ValueError("Dieser Eintrag existiert nicht.")
        result = {"metadata": entry, "revision": revision(entry),
                  "fields": field_definitions(series["category"], [entry])}
        if series["category"] == "audio":
            path = self.spotify_fallback_path(series_key, key)
            result["spotifyFallback"] = read_json(path, {}).get("links", {}).get("spotify", "")
        return result

    def spotify_fallback_path(self, series_key, key):
        return self.data_dir / "overrides" / series_key / f"{key}.json"

    def save_spotify_fallback(self, request):
        series_key = validate_key(request.get("series"), "Reihenschlüssel")
        key = validate_key(request.get("key"), "Eintragsschlüssel")
        url = request.get("url")
        if not isinstance(url, str):
            raise ValueError("Bitte einen Spotify-Link oder ein leeres Feld übergeben.")
        url = url.strip()
        if url:
            link = urlsplit(url)
            if (link.scheme != "https" or link.netloc != "open.spotify.com"
                    or not link.path.strip("/") or any(character.isspace() for character in url)):
                raise ValueError("Bitte einen HTTPS-Link von open.spotify.com eingeben.")
        path = self.spotify_fallback_path(series_key, key)
        with write_lock(self.series_path, timeout=10), write_lock(self.data_dir / series_key, timeout=10):
            record = self.get_entry(series_key, key)
            if "spotifyFallback" not in record:
                raise ValueError("Spotify-Ersatzlinks sind für Hörspiele verfügbar.")
            if request.get("previous") != record["spotifyFallback"]:
                raise ValueError("Der Ersatzlink wurde geändert. Bitte den Eintrag neu laden.")
            previous = read_json(path, {})
            updated = dict(previous)
            links = dict(updated.get("links", {}))
            if url:
                links["spotify"] = url
            else:
                links.pop("spotify", None)
            if links:
                updated["links"] = links
            else:
                updated.pop("links", None)
            if updated != previous:
                if updated:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    save_json(path, updated)
                else:
                    path.unlink()
                try:
                    write_catalog_index(self.data_dir, self.covers_dir)
                except Exception:
                    if previous:
                        save_json(path, previous)
                    else:
                        path.unlink()
                    raise
        return {"spotifyFallback": url}

    def entry_data(self, catalog, series_key, key, entries):
        path = self.data_dir / series_key / f"{key}.json"
        title = catalog["titles"].get(series_key, {}).get(key)
        fallback = entries.get(key)
        if fallback is None and title is not None:
            fallback = {"titel": title}
        return read_json(path) if path.is_file() else fallback

    def save(self, request):
        category = request.get("category")
        if not isinstance(category, str) or category not in MEDIA:
            raise ValueError("Bitte eine Medienart auswählen.")
        series_key = validate_key(request.get("series"), "Reihenschlüssel")
        key = validate_key(request.get("key"), "Eintragsschlüssel")
        if series_key == "kidsaudiospecials" and NUMBER.fullmatch(key):
            raise ValueError("In dieser Reihe bitte einen Textschlüssel für die Sonderfolge verwenden.")
        directory = self.data_dir / series_key
        with write_lock(self.series_path, timeout=10), write_lock(directory, timeout=10):
            catalog = self.catalog()
            series = next((item for item in catalog["series"] if item["key"] == series_key), None)
            new_series = request.get("newSeries")
            if new_series is not None:
                if series is not None or directory.exists():
                    raise ValueError("Der Reihenschlüssel wird bereits verwendet.")
                label = new_series.get("label") if isinstance(new_series, dict) else None
                if not isinstance(label, str) or not label.strip():
                    raise ValueError("Bitte einen Reihennamen eingeben.")
                colors = [new_series.get(field) for field in ("c1", "c2")]
                if any(not isinstance(color, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", color)
                       for color in colors):
                    raise ValueError("Bitte zwei gültige Reihenfarben auswählen.")
                media_type, emoji = MEDIA[category]
                series = {"key": series_key, "label": label.strip(), "emoji": emoji, "c1": colors[0],
                          "c2": colors[1], "category": category, "mediaType": media_type, "status": "aktiv"}
                catalog["series"].append(series)
                catalog["titles"][series_key] = {}
            elif series is None or series["category"] != category:
                raise ValueError("Bitte eine gültige Reihe für diese Medienart auswählen.")

            entries = self.series_entries(series_key)
            old_entry = self.entry_data(catalog, series_key, key, entries)
            if old_entry is not None and request.get("revision") != revision(old_entry):
                raise ValueError("Dieser Schlüssel ist belegt oder der Eintrag wurde geändert. Bitte neu laden.")
            if old_entry is None and request.get("revision") is not None:
                raise ValueError("Dieser Eintrag wurde entfernt. Bitte neu laden.")
            metadata = self.validate_metadata(request.get("metadata"), old_entry or {}, key)
            if category == "movies":
                tmdb_ids = series.setdefault("tmdbIds", {})
                tmdb = metadata.get("ids", {}).get("tmdb")
                if tmdb is None:
                    tmdb_ids.pop(key, None)
                elif type(tmdb) is not int or not 1 <= tmdb <= MAX_NUMBER or not NUMBER.fullmatch(key):
                    raise ValueError("Für TMDB sind eine positive ID und ein nummerierter Filmeintrag nötig.")
                else:
                    tmdb_ids[key] = tmdb
                    metadata.setdefault("links", {})["tmdb"] = f"https://www.themoviedb.org/movie/{tmdb}"
            entries[key] = metadata
            titles = catalog["titles"][series_key]
            titles[key] = metadata["titel"]
            series["count"] = len(titles)
            files = {
                directory / f"{key}.json": metadata,
                directory / "index.json": {"updatedAt": datetime.now(timezone.utc).isoformat(),
                                           "episodes": entries},
                self.series_path: catalog,
            }
            originals = {path: path.read_bytes() if path.exists() else None for path in files}
            directory.mkdir(exist_ok=True)
            written = []
            try:
                for path, content in files.items():
                    save_json(path, content)
                    written.append(path)
                write_catalog_index(self.data_dir, self.covers_dir)
            except Exception:
                for path in reversed(written):
                    if originals[path] is None:
                        path.unlink()
                    else:
                        save_json(path, json.loads(originals[path]))
                if new_series is not None:
                    directory.rmdir()
                raise
            return {"series": series_key, "key": key, "revision": revision(metadata),
                    "files": [f"data/{path.relative_to(self.data_dir)}" for path in files]
                    + ["data/catalog-index.json"]}

    @staticmethod
    def validate_metadata(metadata, previous, key):
        if not isinstance(metadata, dict) or not isinstance(metadata.get("titel"), str) or not metadata["titel"].strip():
            raise ValueError("Bitte einen Titel eingeben.")
        metadata["titel"] = metadata["titel"].strip()
        if NUMBER.fullmatch(key):
            metadata["nummer"] = int(key)
        else:
            metadata.pop("nummer", None)
        try:
            json.dumps(metadata, allow_nan=False)
        except ValueError as error:
            raise ValueError("Zahlen in den Metadaten müssen endlich sein.") from error
        for group in ("links", "ids"):
            if group in metadata and not isinstance(metadata[group], dict):
                raise ValueError(f"{group} muss ein JSON-Objekt sein.")
        for name, value in metadata.get("links", {}).items():
            if value == (previous.get("links") or {}).get(name):
                continue
            try:
                link = urlsplit(value) if isinstance(value, str) else None
                if link and link.scheme in {"http", "https"} and link.hostname and not link.username:
                    continue
            except ValueError:
                pass
            raise ValueError(f"{LABELS.get(name, name)}: Bitte eine vollständige HTTP- oder HTTPS-Adresse eingeben.")
        release = metadata.get("veröffentlichungsdatum")
        if release and release != previous.get("veröffentlichungsdatum"):
            try:
                if not re.fullmatch(r"\d{4}(?:-\d{2}){0,2}", release):
                    raise ValueError
                suffix = {4: "-01-01", 7: "-01", 10: ""}[len(release)]
                date.fromisoformat(release + suffix)
            except (TypeError, ValueError) as error:
                raise ValueError("Veröffentlichungsdatum: Bitte JJJJ, JJJJ-MM oder JJJJ-MM-TT eingeben.") from error
        return metadata


class EditorHandler(BaseHTTPRequestHandler):
    editor = CatalogueEditor()
    assets = {"/": ("index.html", "text/html"), "/editor.css": ("editor.css", "text/css"),
              "/editor.js": ("editor.js", "text/javascript")}

    def reply(self, body, content_type, status=200):
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def json_reply(self, value, status=200):
        self.reply(json.dumps(value, ensure_ascii=False).encode(), "application/json", status)

    def allowed_host(self):
        port = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def do_GET(self):
        if not self.allowed_host():
            self.send_error(403)
            return
        address = urlsplit(self.path)
        params = parse_qs(address.query)
        series = params.get("series", [""])[0]
        try:
            if address.path in self.assets:
                filename, kind = self.assets[address.path]
                self.reply((ASSETS / filename).read_bytes(), kind)
            elif address.path == "/api/catalog":
                catalog = self.editor.catalog()
                self.json_reply({"categories": catalog["categories"], "series": catalog["series"],
                                 "fields": {category: field_definitions(category, []) for category in MEDIA}})
            elif address.path == "/api/series":
                self.json_reply(self.editor.series_info(series))
            elif address.path == "/api/entry":
                self.json_reply(self.editor.get_entry(series, params.get("key", [""])[0]))
            else:
                self.send_error(404)
        except (ValueError, KeyError) as error:
            self.json_reply({"error": str(error)}, 400)
        except OSError as error:
            self.json_reply({"error": str(error)}, 500)

    def do_POST(self):
        if not self.allowed_host():
            self.send_error(403)
            return
        save_handlers = {"/api/save": self.editor.save,
                         "/api/spotify-fallback": self.editor.save_spotify_fallback}
        if self.path not in save_handlers:
            self.send_error(404)
            return
        if self.headers.get_content_type() != "application/json":
            self.send_error(415)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2_000_000:
                raise ValueError("Die Anfrage ist leer oder zu groß.")
            request = json.loads(self.rfile.read(size))
            if not isinstance(request, dict):
                raise ValueError("Ungültige Eingabe.")
            self.json_reply(save_handlers[self.path](request))
        except (ValueError, KeyError, RuntimeError) as error:
            self.json_reply({"error": str(error)}, 400)
        except OSError as error:
            self.json_reply({"error": str(error)}, 500)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Lokales DDF-Redaktionsformular starten.")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), EditorHandler) as server:
        print(f"Redaktionsformular: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

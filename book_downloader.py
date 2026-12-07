import argparse
import json
import re
import time
import unicodedata
from datetime import date, datetime, timezone
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from string import ascii_lowercase
from tempfile import NamedTemporaryFile
from urllib.parse import quote, urlencode, urljoin, urlsplit
from urllib.request import Request, urlopen

from catalog_index import write_catalog_index
from cover_downloader import get_image_extension
from project_files import COVERS_DIR, DATA_DIR, save_json, write_lock

WIKI = "https://diedreifragezeichen.fandom.com"
ROCKY = "https://www.rocky-beach.com/cover/coverueber.html"
SOURCE_ERRORS = (OSError, ValueError)
WIKI_FIELDS = {
    "mainbooks": (("buch:autor", "autor"), ("ersterscheinung usa", "buch:ersterscheinung", "ersterscheinung d")),
    "kidsbooks": (("autor", "erzählt_von"), ("ersterscheinung buch", "ersterscheinung")),
    "rbc": (("autorin", "autor"), ("ersterscheinung",)),
}
GERMAN_MONTHS = (
    "januar", "februar", "märz", "april", "mai", "juni",
    "juli", "august", "september", "oktober", "november", "dezember",
)
WIKI_LISTS = {
    "kidsbooks": ("Die drei ??? Kids", "Jahr (Buch)", "Autor"),
    "rbc": ("Rocky Beach Crimes", "Erscheinungsjahr", "Autor*in"),
}


def fetch(url, fallback="utf-8"):
    request = Request(url, headers={"User-Agent": "DDF-Tracker-BookDownloader/1.0"})
    with urlopen(request, timeout=20) as response:
        return response.read(), response.headers.get_content_charset() or fallback


def get_text(url, fallback="utf-8"):
    body, charset = fetch(url, fallback)
    return body.decode(charset)


def title_key(title):
    title = unicodedata.normalize("NFC", title).casefold()
    title = "".join(char for char in title if unicodedata.category(char) != "Cc")
    title = re.sub(r"\b(?:die drei\s*(?:\?\?\?|\[fragezeichen\])(?:\s*kids)?|alfred hitchcock|rocky beach crimes)",
                   " ", title)
    title = re.sub(r"\[fragezeichen\]", " ", title)
    words = re.findall(r"[^\W_]+", title)
    while words and (words[0].isdecimal() or words[0] == "und"):
        words.pop(0)
    return " ".join(words)


def wiki_text(fragment):
    fragment = re.sub(r"<sup\b[^>]*>.*?</sup>", "", fragment, flags=re.S)
    fragment = re.sub(r"<br\s*/?>", ", ", fragment, flags=re.I)
    return " ".join(unescape(re.sub(r"<[^>]*>", "", fragment)).split())


def wiki_date(value):
    value = re.split(r"\s*/\s*|\s*\([^)]*\),\s*", value, maxsplit=1)[0].strip().casefold()
    value = value.replace("ferbruar", "februar")
    if re.fullmatch(r"[1-9]\d{3}", value):
        return value
    numeric = re.fullmatch(r"(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})", value)
    named = re.fullmatch(r"(\d{1,2})\.\s*([^\W\d_]+)\s+(\d{4})", value)
    month_only = re.fullmatch(r"([^\W\d_]+)\s+([1-9]\d{3})", value)
    try:
        if numeric:
            day, month, year = map(int, numeric.groups())
            return date(year, month, day).isoformat()
        if named and named[2] in GERMAN_MONTHS:
            return date(int(named[3]), GERMAN_MONTHS.index(named[2]) + 1, int(named[1])).isoformat()
        if month_only and month_only[1] in GERMAN_MONTHS:
            return f"{month_only[2]}-{GERMAN_MONTHS.index(month_only[1]) + 1:02d}"
    except ValueError:
        pass
    return None


def wiki_page(title):
    params = {"action": "parse", "page": title, "redirects": 1,
              "prop": "text", "format": "json", "formatversion": 2}
    response = json.loads(get_text(WIKI + "/api.php?" + urlencode(params)))
    if "error" in response and response["error"].get("code") != "missingtitle":
        raise ValueError(response["error"].get("info", "Fehler der Wiki-API"))
    return response.get("parse", {})


def wiki_url(title):
    return WIKI + "/wiki/" + quote(title.replace(" ", "_"), safe="")


def wiki_book_list(series):
    title, year_header, author_header = WIKI_LISTS[series]
    listings = {}
    for table in re.findall(r"<table\b[^>]*>(.*?)</table>", wiki_page(title).get("text", ""), re.S):
        headers = [wiki_text(value) for value in re.findall(r"<th\b[^>]*>(.*?)</th>", table, re.S)]
        if not {"Titel", year_header, author_header}.issubset(headers):
            continue
        for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", table, re.S):
            cells = [wiki_text(value) for value in re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S)]
            if len(cells) != len(headers):
                continue
            name = cells[headers.index("Titel")]
            short_name = re.split(r"\s+[–—-]\s+", name, maxsplit=1)[0] if series == "rbc" else name
            released = wiki_date(cells[headers.index(year_header)])
            metadata = {"titel": name}
            if cells[headers.index(author_header)]:
                metadata["autor"] = cells[headers.index(author_header)]
            if released:
                field, value = wiki_release_field(released)
                metadata[field] = value
            listings.setdefault(title_key(short_name), metadata)
    return listings


def wiki_release_field(released):
    if len(released) == 4:
        return "erscheinungsjahr", int(released)
    return "veröffentlichungsdatum", released


def update_wiki(entry, series, title, listing=None):
    page = wiki_page(title)
    if not page and not listing:
        params = {"action": "query", "list": "search", "srsearch": title,
                  "format": "json", "formatversion": 2}
        results = json.loads(get_text(WIKI + "/api.php?" + urlencode(params)))
        matches = {item["title"] for item in results.get("query", {}).get("search", [])
                   if title_key(item["title"]) == title_key(title) and item["title"] != title}
        if len(matches) == 1:
            page = wiki_page(matches.pop())
    if not page or not page.get("title") or title_key(page["title"]) != title_key(title):
        return False
    infoboxes = re.findall(r'<aside\b[^>]*class="[^"]*\bportable-infobox\b[^"]*"[^>]*>(.*?)</aside>',
                           page.get("text", ""), re.S)
    author_keys, release_keys = WIKI_FIELDS[series]
    for box in infoboxes:
        matches = re.findall(
            r'<div\b[^>]*data-source="([^"]+)"[^>]*>\s*<h3\b[^>]*>.*?</h3>\s*'
            r'<div\b[^>]*class="[^"]*\bpi-data-value\b[^"]*"[^>]*>(.*?)</div>',
            box, re.S,
        )
        values = {key.casefold(): wiki_text(value) for key, value in matches}
        author = next((values[key] for key in author_keys if values.get(key)), None)
        if not author or not (any(key in values for key in release_keys) or
                              (series == "kidsbooks" and values.get("erzählt_von"))):
            continue
        heading = re.search(r'<h2\b[^>]*data-source="(?:name|title1)"[^>]*>(.*?)</h2>', box, re.I | re.S)
        entry["titel"] = (wiki_text(heading[1]) if heading else "") or page["title"]
        entry["autor"] = author
        for field, key in (("originaltitel", "originaltitel"), ("übersetzt_von", "übersetzung")):
            if values.get(key):
                entry[field] = values[key]
        german = wiki_date(values.get("ersterscheinung d", ""))
        if german:
            entry["deutsche_ersterscheinung"] = german
        released = next((parsed for key in release_keys
                         if (parsed := wiki_date(values.get(key, "")))), None)
        if not released and series == "kidsbooks" and not (
            listing and ("erscheinungsjahr" in listing or "veröffentlichungsdatum" in listing)
        ):
            intro = page["text"].partition("</aside>")[2].split("<h2", 1)[0]
            book_date = re.search(
                r"(?:wurde (\d{4}) als Buch veröffentlicht|"
                r"Das Buch ist am (\d{1,2}\. [^\W\d_]+ \d{4}) erschienen)",
                wiki_text(intro), re.I,
            )
            if book_date:
                released = wiki_date(book_date[1] or book_date[2])
        if released:
            field, value = wiki_release_field(released)
            entry[field] = value
        elif listing:
            for field in ("erscheinungsjahr", "veröffentlichungsdatum"):
                if field in listing:
                    entry[field] = listing[field]
                    entry.setdefault("links", {})["wiki_reihe"] = wiki_url(WIKI_LISTS[series][0])
        entry.setdefault("links", {})["wiki"] = wiki_url(page["title"])
        return True
    return False


class ArchivePage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.titles = {}
        self.images = {}
        self.cell = ""
        self.link = None
        self.text = []
        self.german = []
        self.italics = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "td":
            self.cell = attrs.get("class", "")
            self.text, self.german = [], []
        elif tag == "a" and self.cell == "cov-uebe-zahl":
            self.link = attrs.get("href")
        elif tag == "i" and self.cell == "cov-uebe-tite":
            self.italics = True
        elif tag == "img":
            src = attrs.get("src", "")
            match = re.fullmatch(r"bilder/[a-z0-9+_-]+-(de|us)-[a-z0-9+_.-]+\.(?:jpg|jpeg|png|webp)", src, re.I)
            if match:
                self.images.setdefault(src, match.group(1).upper())

    def handle_data(self, data):
        if self.cell == "cov-uebe-tite":
            self.text.append(data)
            if self.italics:
                self.german.append(data)

    def handle_endtag(self, tag):
        if tag == "i":
            self.italics = False
        if tag == "td":
            if self.cell == "cov-uebe-tite":
                if self.link and re.fullmatch(r"[a-z0-9-]+-cover\.html", self.link, re.I):
                    self.titles.setdefault(title_key(" ".join(self.german or self.text)), set()).add(self.link)
                self.link = None
            self.cell = ""


def archive_page(url):
    host = urlsplit(url)
    if host.scheme != "https" or host.netloc != "www.rocky-beach.com" or not host.path.startswith("/cover/"):
        raise ValueError("Nur Coverarchiv-Seiten auf www.rocky-beach.com sind zulässig.")
    parser = ArchivePage()
    parser.feed(get_text(url, "latin-1"))
    return parser


def add_covers(entry, directory, number, url):
    images = archive_page(url).images
    if not images:
        print("  Keine deutschen oder US-Cover auf dieser Archivseite.")
        return 0
    directory.mkdir(parents=True, exist_ok=True)
    existing = [path for path in directory.iterdir() if path.is_file() and
                re.fullmatch(rf"{number}(?:_?[a-z])?\.(?:png|jpe?g|webp)", path.name, re.I)]
    used = {path.stem.removeprefix(str(number)).lstrip("_").lower() for path in existing}
    contents = {path.read_bytes() for path in existing}
    registered = entry.setdefault("cover_archiv", {})
    links = entry.setdefault("links", {})
    known_urls = set(links.get("cover2") or [])
    failures = 0
    for source, country in images.items():
        image_url = urljoin(url, source)
        if image_url in known_urls or any(info.get("url") == image_url and (directory / name).is_file()
                                           for name, info in registered.items()):
            continue
        suffix = next((letter for letter in ascii_lowercase if letter not in used), None)
        if suffix is None:
            print("  Alle Suffixe a–z sind belegt.")
            break
        try:
            image, _ = fetch(image_url)
            extension = get_image_extension(image)
            if not extension:
                raise ValueError("Unbekanntes Bildformat")
            if image in contents:
                continue
            filename = f"{number}{suffix}.{extension}"
            with NamedTemporaryFile(dir=directory, delete=False) as file:
                temporary = Path(file.name)
                try:
                    file.write(image)
                    file.close()
                    (directory / filename).hardlink_to(temporary)
                finally:
                    temporary.unlink(missing_ok=True)
            contents.add(image)
            used.add(suffix)
            registered[filename] = {"land": country, "url": image_url}
            print(f"  Cover {filename} ({country})")
            time.sleep(0.15)
        except SOURCE_ERRORS as error:
            print(f"  Cover konnte nicht geladen werden: {error}")
            failures += 1
    links["cover_quelle"] = url
    return failures


def main():
    parser = argparse.ArgumentParser(description="Lädt Buchmetadaten aus dem Drei-Fragezeichen-Wiki und optional Cover vom Rocky-Beach-Archiv.")
    parser.add_argument("--series", choices=WIKI_FIELDS, default="mainbooks")
    parser.add_argument("--number", type=int, action="append", help="Nur diesen Band laden. Mehrfach verwendbar.")
    parser.add_argument("--archive-url", help="Manuell zugeordnete Archivseite. Erfordert genau eine Bandnummer.")
    parser.add_argument("--no-covers", action="store_true", help="Nur Metadaten ergänzen.")
    args = parser.parse_args()
    if args.archive_url and len(args.number or []) != 1:
        parser.error("--archive-url erwartet genau ein --number.")
    catalog = json.loads((DATA_DIR / "series.json").read_text(encoding="utf-8"))
    series = next(item for item in catalog["series"] if item["key"] == args.series)
    titles = catalog["titles"][args.series]
    numbers = list(dict.fromkeys(args.number or map(int, titles)))
    if any(str(number) not in titles for number in numbers):
        parser.error("Mindestens eine Bandnummer fehlt in der gewählten Reihe.")

    archive = {}
    if not args.no_covers and not args.archive_url:
        try:
            archive = archive_page(ROCKY).titles
        except SOURCE_ERRORS as error:
            print(f"Coverarchiv konnte nicht geladen werden: {error}")
    directory = DATA_DIR / args.series
    covers = COVERS_DIR / series.get("coverDirectory", args.series)
    index_path = directory / "index.json"
    failures = 0
    listings = {}
    if args.series in WIKI_LISTS:
        try:
            listings = wiki_book_list(args.series)
        except SOURCE_ERRORS as error:
            print(f"Wiki-Reihentabelle konnte nicht geladen werden: {error}")
    with write_lock(directory):
        directory.mkdir(parents=True, exist_ok=True)
        entries = json.loads(index_path.read_text(encoding="utf-8"))["episodes"] if index_path.is_file() else {}
        for number in numbers:
            key = str(number)
            title = titles[key]
            print(f"Band {number}: {title}")
            path = directory / f"{number}.json"
            previous = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else entries.get(key, {})
            entry = {"nummer": number, "titel": title}
            if previous.get("cover_archiv"):
                entry["cover_archiv"] = previous["cover_archiv"]
            cover_links = {key: value for key, value in previous.get("links", {}).items()
                           if key in {"cover", "cover2", "cover_quelle"}}
            if cover_links:
                entry["links"] = cover_links
            wiki_found = False
            listing = listings.get(title_key(title))
            try:
                wiki_found = update_wiki(entry, args.series, title, listing)
            except SOURCE_ERRORS as error:
                print(f"  Wiki-Abruf fehlgeschlagen: {error}")
            if not wiki_found and listing:
                entry.update(listing)
                entry.setdefault("links", {})["wiki"] = wiki_url(WIKI_LISTS[args.series][0])
                wiki_found = True
            if not wiki_found:
                print("  Keine passenden Buchdaten im Wiki gefunden.")
                failures += 1
            if not args.no_covers:
                candidates = archive.get(title_key(title), set())
                url = args.archive_url or (urljoin(ROCKY, next(iter(candidates))) if len(candidates) == 1 else None)
                if url:
                    try:
                        failures += add_covers(entry, covers, number, url)
                    except SOURCE_ERRORS as error:
                        print(f"  Coverarchiv konnte nicht gelesen werden: {error}")
                        failures += 1
                else:
                    print("  Keine eindeutige Coverarchiv-Seite gefunden.")
            save_json(path, entry)
            entries[key] = entry
            time.sleep(0.2)
        if entries:
            save_json(index_path, {"updatedAt": datetime.now(timezone.utc).isoformat(), "episodes": entries})
    write_catalog_index(DATA_DIR, COVERS_DIR)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())

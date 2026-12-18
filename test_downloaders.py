import argparse
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import metadata_downloader
import movie_downloader
from book_downloader import ArchivePage, add_covers, title_key
from catalog_editor import CatalogueEditor
from catalog_index import write_catalog_index
from project_files import save_json, write_lock


class DownloaderTests(unittest.TestCase):
    def test_kids_catalog_splits_numbered_and_unnumbered_episodes(self):
        base = "https://dreimetadaten.de/data/Kids/"
        regular = {"nummer": 57, "titel": "Der Weihnachtsdieb",
                   "links": {"json": base + "57/metadata.json"}}
        special = {"titel": "Ein neuer Adventskalender",
                   "links": {"json": base + "Neuer-Adventskalender/metadata.json"}}
        catalog = {"kids": [regular, special]}
        main = metadata_downloader.SERIES["kidsaudio"]
        specials = metadata_downloader.SERIES["kidsaudiospecials"]

        self.assertEqual(metadata_downloader.get_episodes(main, catalog),
                         {57: regular["links"]["json"]})
        self.assertEqual(metadata_downloader.get_episodes(specials, catalog),
                         {"neuer-adventskalender": special["links"]["json"]})
        metadata_downloader.validate_metadata(special, "neuer-adventskalender", specials)

        with TemporaryDirectory() as temporary:
            directory = Path(temporary)
            index = directory / "index.json"
            original = {"updatedAt": "unchanged", "episodes": {"neuer-adventskalender": special}}
            save_json(index, original)
            save_json(directory / "neuer-adventskalender.json", special)
            args = argparse.Namespace(all=True, from_number=None, to_number=None)
            with patch.object(metadata_downloader, "download_metadata", return_value=special), \
                    patch.object(metadata_downloader.time, "sleep"), patch("builtins.print"):
                self.assertEqual(metadata_downloader.update_series(specials, args, directory, catalog), 0)
            self.assertEqual(json.loads(index.read_text()), original)

    def test_book_archive_uses_german_title_instead_of_archive_number(self):
        page = ArchivePage()
        page.feed("""
            <td class="cov-uebe-zahl"><a href="002-cover.html">2</a></td>
            <td class="cov-uebe-tite">The Stuttering Parrot<br><i>… und der Super-Papagei</i></td>
            <td class="cov-uebe-zahl"><a href="003-cover.html">3</a></td>
            <td class="cov-uebe-tite">The Whispering Mummy<br><i>… und die flüsternde Mumie</i></td>
        """)
        self.assertEqual(page.titles[title_key("Die flüsternde Mumie")], {"003-cover.html"})
        self.assertEqual(title_key("\x98Die\x9c drei ??? und das Gespensterschloß"),
                         title_key("Das Gespensterschloss"))

    def test_book_covers_keep_existing_files_and_limit_countries(self):
        with TemporaryDirectory() as temporary:
            directory = Path(temporary)
            main, extra = directory / "1.jpg", directory / "1_a.png"
            main.write_bytes(b"\xff\xd8\xffmain")
            extra.write_bytes(b"\x89PNG\r\n\x1a\nextra")
            archive = ArchivePage()
            archive.feed('<img src="bilder/01-de-a.jpg"><img src="bilder/01-us-b.jpg">'
                         '<img src="bilder/01-sk-a.jpg">')
            entry = {}
            with patch("book_downloader.archive_page", return_value=archive), \
                    patch("book_downloader.fetch", side_effect=[
                        (main.read_bytes(), "utf-8"), (b"\xff\xd8\xffnew", "utf-8"),
                    ]) as fetch, patch("book_downloader.time.sleep"), patch("builtins.print"):
                self.assertEqual(add_covers(entry, directory, 1, "https://www.rocky-beach.com/cover/001-cover.html"), 0)
            self.assertEqual(fetch.call_count, 2)
            self.assertEqual(main.read_bytes(), b"\xff\xd8\xffmain")
            self.assertEqual(extra.read_bytes(), b"\x89PNG\r\n\x1a\nextra")
            self.assertEqual((directory / "1b.jpg").read_bytes(), b"\xff\xd8\xffnew")
            self.assertEqual(entry["cover_archiv"]["1b.jpg"]["land"], "US")

    def test_failed_replace_preserves_existing_json(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "index.json"
            save_json(path, {"old": True})
            with patch.object(Path, "replace", side_effect=OSError("Schreibfehler")):
                with self.assertRaises(OSError):
                    save_json(path, {"old": False})
            self.assertEqual(json.loads(path.read_text()), {"old": True})
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_series_lock_blocks_second_writer(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "mainaudio"
            with write_lock(path):
                with self.assertRaises(RuntimeError):
                    with write_lock(path):
                        self.fail("Zweiter Schreiber erhielt die Sperre")
                with write_lock(path.with_name("kidsaudio")):
                    pass
            with write_lock(path):
                pass

    def test_movie_recovery_uses_index_when_detail_is_missing(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            data_dir = root / "data"
            directory = data_dir / "moviesnew"
            directory.mkdir(parents=True)
            entry = {"nummer": 1, "titel": "Test", "ids": {"tmdb": 42}}
            index_path = directory / "index.json"
            save_json(index_path, {"episodes": {"1": entry}})
            series = {"key": "moviesnew", "label": "Neue Filme", "tmdbIds": {"1": 42}}

            with patch.object(movie_downloader, "DATA_DIR", data_dir), \
                    patch.object(movie_downloader, "COVERS_DIR", root / "covers"), \
                    patch.object(movie_downloader, "tmdb_movie", side_effect=ValueError("API-Ausfall")), \
                    patch("builtins.print"):
                self.assertEqual(movie_downloader.update_series(series, {"1": "Test"}, False, "test"), 1)

            self.assertEqual(json.loads(index_path.read_text())["episodes"], {"1": entry})
            self.assertEqual(json.loads((directory / "1.json").read_text()), entry)

    def test_spotify_fallback_is_separate_and_yields_to_source(self):
        with TemporaryDirectory() as temporary:
            data = Path(temporary)
            series = data / "mainaudio"
            series.mkdir()
            save_json(data / "series.json", {
                "series": [{"key": "mainaudio", "category": "audio", "mediaType": "audio"}],
                "titles": {"mainaudio": {"242": "Und das weiße Auge"}},
            })
            episode = {"titel": "Und das weiße Auge", "links": {"bookbeat": "https://example.org/book"}}
            save_json(series / "242.json", episode)
            save_json(series / "index.json", {"episodes": {"242": episode}})
            editor = CatalogueEditor(data, data / "covers")
            fallback = "https://open.spotify.com/album/fallback?si=example"
            source = "https://open.spotify.com/album/source"
            request = {"series": "mainaudio", "key": "242", "url": fallback, "previous": ""}

            def summary_spotify():
                catalog = json.loads((data / "catalog-index.json").read_text())
                return catalog["metadata"]["mainaudio"]["242"].get("links", {}).get("spotify")

            editor.save_spotify_fallback(request)
            self.assertEqual(editor.get_entry("mainaudio", "242")["spotifyFallback"], fallback)
            self.assertEqual(json.loads((series / "242.json").read_text()), episode)
            self.assertEqual(json.loads((series / "index.json").read_text())["episodes"]["242"], episode)
            self.assertEqual(summary_spotify(), fallback)

            episode["links"]["spotify"] = source
            save_json(series / "index.json", {"episodes": {"242": episode}})
            write_catalog_index(data, data / "covers")
            self.assertEqual(summary_spotify(), source)
            self.assertEqual(editor.get_entry("mainaudio", "242")["spotifyFallback"], fallback)

            editor.save_spotify_fallback({**request, "url": "", "previous": fallback})
            self.assertFalse((data / "overrides" / "mainaudio" / "242.json").exists())
            self.assertEqual(summary_spotify(), source)

    def test_catalog_lists_real_cover_variants_and_only_summary_fields(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            data = root / "data"
            covers = root / "covers"
            (data / "test").mkdir(parents=True)
            (covers / "images").mkdir(parents=True)
            save_json(data / "series.json", {"series": [{"key": "test", "coverDirectory": "images"}]})
            save_json(data / "test" / "index.json", {"episodes": {"1": {
                "titel": "Test", "veröffentlichungsdatum": "2027-01-02", "beschreibung": "Details",
            }}})
            for name in ("1.png", "1_a.png", "1b.jpg", "1_c.webp"):
                (covers / "images" / name).touch()
            write_catalog_index(data, covers)
            catalog = json.loads((data / "catalog-index.json").read_text())
            self.assertEqual(catalog["covers"]["images"]["1"], ["1.png", "1_a.png", "1b.jpg", "1_c.webp"])
            self.assertEqual(catalog["metadata"]["test"]["1"], {
                "titel": "Test", "veröffentlichungsdatum": "2027-01-02",
            })


if __name__ == "__main__":
    unittest.main()

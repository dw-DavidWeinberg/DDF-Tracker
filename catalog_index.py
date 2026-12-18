import json
import re

from project_files import COVER_EXTENSIONS, COVERS_DIR, DATA_DIR, save_json, write_lock


def write_catalog_index(data_dir=DATA_DIR, covers_dir=COVERS_DIR):
    output = data_dir / "catalog-index.json"
    with write_lock(output, timeout=30):
        catalog = json.loads((data_dir / "series.json").read_text(encoding="utf-8"))
        summaries = {}
        covers = {}
        for series in catalog["series"]:
            key = series["key"]
            path = data_dir / key / "index.json"
            if path.is_file():
                episodes = json.loads(path.read_text(encoding="utf-8"))["episodes"]
                summaries[key] = {}
                for entry_key, entry in episodes.items():
                    summary = {field: entry[field] for field in
                               ("titel", "veröffentlichungsdatum") if entry.get(field)}
                    fields = ("steam", "googlePlay", "appStore", "manufacturer") if (
                        series.get("mediaType") == "game") else ("spotify",)
                    links = entry.get("links") or {}
                    selected = {field: links[field] for field in fields if links.get(field)}
                    if selected:
                        summary["links"] = selected
                    summaries[key][entry_key] = summary

            if series.get("mediaType") == "audio":
                for override in sorted((data_dir / "overrides" / key).glob("*.json")):
                    entry_key = override.stem
                    title = catalog.get("titles", {}).get(key, {}).get(entry_key)
                    if entry_key not in summaries.get(key, {}) and not title:
                        continue
                    summary = summaries.setdefault(key, {}).setdefault(entry_key, {"titel": title})
                    if summary.get("links", {}).get("spotify"):
                        continue
                    fallback = json.loads(override.read_text(encoding="utf-8")).get("links", {}).get("spotify")
                    if fallback:
                        summary.setdefault("links", {})["spotify"] = fallback

            name = series.get("coverDirectory", key)
            directory = covers_dir / name
            if name in covers or not directory.is_dir():
                continue
            images = {}
            for image in sorted(directory.iterdir(), key=lambda p: (
                COVER_EXTENSIONS.index(p.suffix[1:]) if p.suffix[1:] in COVER_EXTENSIONS else len(COVER_EXTENSIONS),
                p.name,
            )):
                if image.is_file() and image.suffix[1:] in COVER_EXTENSIONS:
                    match = re.fullmatch(r"(\d+)([a-z])", image.stem) or re.fullmatch(
                        r"([a-z0-9]+(?:-[a-z0-9]+)*)(?:_([a-z]))?", image.stem
                    )
                    if match:
                        key, suffix = match.groups()
                        images.setdefault(key, {}).setdefault(suffix or "", image.name)
            covers[name] = {key: [variants[suffix] for suffix in sorted(variants)]
                            for key, variants in images.items()}
        save_json(output, {"metadata": summaries, "covers": covers}, compact=True)


if __name__ == "__main__":
    write_catalog_index()

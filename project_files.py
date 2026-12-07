import hashlib
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile, gettempdir

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
COVERS_DIR = ROOT / "covers"
COVER_EXTENSIONS = ("jpg", "png", "webp", "jpeg")


def save_json(path, data, *, compact=False):
    with NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temporary_path = Path(temporary.name)
    try:
        options = {"separators": (",", ":")} if compact else {"indent": 2}
        temporary_path.write_text(json.dumps(data, ensure_ascii=False, **options) + "\n", encoding="utf-8")
        temporary_path.replace(path)
    finally:
        temporary_path.unlink(missing_ok=True)


@contextmanager
def write_lock(path, timeout=0):
    key = hashlib.sha256(str(path.resolve()).encode()).hexdigest()
    lock_path = Path(gettempdir()) / f"ddf-tracker-{key}.sqlite"
    connection = sqlite3.connect(lock_path, timeout=timeout)
    try:
        try:
            connection.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError as error:
            raise RuntimeError(f"Schreibsperre für {path.name} konnte nicht gesetzt werden.") from error
        yield
    finally:
        connection.close()

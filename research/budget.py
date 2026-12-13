"""An attempt counts as soon as a worker reserves it. Never store prompts or credentials."""
from contextlib import closing
import sqlite3


class Ledger:
    """Use a shared, durable SQLite transaction before every billable network request."""

    def __init__(self, path, limit):
        if type(limit) is not int or limit < 0:
            raise ValueError("A nonnegative integer request limit is required")
        self.path = path
        with closing(sqlite3.connect(path, timeout=30)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS quota(id INTEGER PRIMARY KEY, maximum INTEGER NOT NULL)")
            db.execute("INSERT OR IGNORE INTO quota VALUES (1,?)", (limit,))
            if db.execute("SELECT maximum FROM quota WHERE id=1").fetchone()[0] != limit:
                raise ValueError("Budget differs from the existing allowance")
            db.execute("""CREATE TABLE IF NOT EXISTS attempts(
                seq INTEGER PRIMARY KEY, kind TEXT, digest TEXT,
                started TEXT DEFAULT CURRENT_TIMESTAMP, ms INTEGER, prompt INTEGER, completion INTEGER)""")

    def reserve(self, kind, digest):
        with closing(sqlite3.connect(self.path, timeout=30)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            cur = db.execute("""INSERT INTO attempts(kind,digest)
                SELECT ?,? WHERE (SELECT COUNT(*) FROM attempts)<(SELECT maximum FROM quota WHERE id=1)""",
                             (kind, digest))
            if cur.rowcount != 1:
                raise RuntimeError("Shared request allowance has been reached")
            return cur.lastrowid

    def finish(self, seq, ms, prompt=None, completion=None):
        with closing(sqlite3.connect(self.path, timeout=30)) as db, db:
            db.execute("UPDATE attempts SET ms=?,prompt=?,completion=? WHERE seq=?", (ms, prompt, completion, seq))

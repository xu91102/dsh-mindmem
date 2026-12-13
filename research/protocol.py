"""Memory-only controls and MindMem Appendix B scoring. No model or dataset downloads."""
import re
from collections import Counter
import sqlite3
from pathlib import Path
from contextlib import AbstractContextManager

_STOP = frozenset("""
the and that this these those have has had are was were how can could your our any
what does did about for there where when which they why from who would please whose
their his her she with into before after tell based previous some you its been
""".split())


def dimensions():
    """Read the deployment taxonomy without maintaining a second list."""
    source = (Path(__file__).parents[1] / "src" / "slots.ts").read_text(encoding="utf-8")
    ids = re.findall(r"'([a-z._]+)'", source.split("z.enum([", 1)[1].split("])", 1)[0])
    if len(set(ids)) != 40:
        raise ValueError("Unable to read all state dimensions")
    return ids


class Archive(AbstractContextManager):
    """Isolated BM25 control. Each user's document statistics use only its visible prefix."""

    def __init__(self):
        self.rows = {}
        self.db = sqlite3.connect(":memory:")
        self.db.execute("CREATE VIRTUAL TABLE histories USING fts5(body, tokenize='porter unicode61')")
        self.loaded = None

    def __exit__(self, *exc):
        self.db.close()

    def add(self, space, key, timestamp, text):
        if not isinstance(text, str) or not text.strip() or type(timestamp) is not int:
            raise ValueError("Invalid observation")
        items = self.rows.setdefault(space, {})
        if key in items:
            raise ValueError("Duplicate source")
        items[key] = dict(id=key, created_at=timestamp, memory=text)
        self.loaded = None

    def prepare(self, space, before=None):
        """Exclude future and invisible observations even from corpus frequency counts."""
        if self.loaded == (space, before):
            return
        self.db.execute("DELETE FROM histories")
        self.visible = [row for row in self.rows.get(space, {}).values()
                        if before is None or row["created_at"] < before]
        self.db.executemany("INSERT INTO histories(rowid,body) VALUES (?,?)",
                            ((i, x["memory"]) for i, x in enumerate(self.visible, 1)))
        self.db.commit()
        self.loaded = (space, before)

    def search(self, space, question, k, before=None):
        """Rank by FTS5, returning timestamp order with original ranks available for recall."""
        if type(k) is not int or k < 1:
            raise ValueError("Expected a positive cutoff")
        self.prepare(space, before)
        words = dict.fromkeys(w for w in re.findall(r"\w+", question.lower())
                              if len(w) > 1 and w not in _STOP)
        if not words:
            return []
        query = " OR ".join(f'"{word}"' for word in words)
        rows = self.db.execute(
            "SELECT rowid, rank FROM histories WHERE histories MATCH ? ORDER BY rank LIMIT ?",
            (query, k),
        )
        hits = [dict(self.visible[row - 1], score=-score, rank=i)
                for i, (row, score) in enumerate(rows, 1)]
        return sorted(hits, key=lambda x: x["created_at"])


def valid(sample, decision):
    """Apply the binary format gate to independent, per-request state and candidate IDs."""
    if not isinstance(decision, dict) or set(decision) != {"tau", "S", "V"}:
        return False
    if not isinstance(decision["tau"], str) or not decision["tau"].strip():
        return False
    for label, field in (("S", "states"), ("V", "candidates")):
        selected = decision[label]
        if not isinstance(selected, list) or any(type(i) is not int or i not in sample[field] for i in selected):
            return False
        if len(selected) != len(set(selected)):
            return False
    if "groups" in sample:
        counts = Counter(sample["groups"][i] for i in decision["S"])
        if max(counts.values(), default=0) > 8:
            return False
    return True


def bounded(sample, decision):
    """Validate inference IDs before applying the per-dimension selection limit."""
    if not valid({"states": sample["states"], "candidates": sample["candidates"]}, decision):
        return None
    counts = Counter()
    kept = []
    for state in decision["S"]:
        group = sample["groups"][state]
        counts[group] += 1
        if counts[group] <= 8:
            kept.append(state)
    return dict(decision, S=kept)


def assemble(sample, decision, cap):
    """Follow only links in the supplied snapshot, deduplicate and order by source time."""
    if not valid(sample, decision) or type(cap) is not int or cap < 1:
        raise ValueError("Invalid selection or cap")
    linked = [key for i in decision["S"] for key in sample["states"][i]]
    episodes = [sample["candidates"][i] for i in decision["V"]]
    unique = list(dict.fromkeys(linked + episodes))
    if not set(unique) <= sample["evidence"].keys():
        raise ValueError("Source outside visible snapshot")
    return sorted(unique[:cap], key=sample["evidence"].__getitem__)


def f1(selected, expected):
    """Exact set match F1, including a perfect score for two empty selections."""
    a, b = set(selected), set(expected)
    return 2 * len(a & b) / (len(a) + len(b)) if a or b else 1.0


def reward(sample, decision, score):
    """Use the fixed generator's 0–4 judge score. Linked sources never inflate V."""
    if not valid(sample, decision):
        return 0.0
    if type(score) is not int or not 0 <= score <= 4:
        raise ValueError("Expected a judge score in 0..4")
    accuracy = sum(f1(decision[k], sample["target"][k]) for k in ("S", "V")) / 2
    return 0.10 + 0.30 * accuracy + 0.60 * score / 4


def visible_history(records, role, cutoff):
    """Resolve time, ties and audience before indexing or forming any model input."""
    if not isinstance(role, str) or not role.strip() or type(cutoff) is not int or not isinstance(records, list):
        raise ValueError("Invalid role, cutoff or timeline")
    keys, result = set(), []
    for row in records:
        key, stamp, audience = row["key"], row["time"], row["visible_to"]
        if not isinstance(key, str) or not key.strip() or key in keys or type(stamp) is not int:
            raise ValueError("Expected unique message keys and integer observation times")
        if not isinstance(audience, list) or any(not isinstance(r, str) or not r.strip() for r in audience):
            raise ValueError("Expected a list of visible roles")
        keys.add(key)
        if stamp < cutoff and role in audience:
            result.append(row)
    return sorted(result, key=lambda row: row["time"])

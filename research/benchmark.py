"""Measure source recall and retrieval cost independently of answer generation."""
import argparse
import ast
import json
import re
import statistics
import time
from pathlib import Path

from protocol import Archive


def evidence_ids(items):
    """Split joined references and canonicalize numeric components without guessing missing IDs."""
    result = set()
    for item in items:
        for part in re.split(r"[;\s]+", item.strip()):
            match = re.fullmatch(r"D:?(\d+):(\d+)", part)
            result.add(f"D{int(match[1])}:{int(match[2])}" if match else part)
    return result


def locomo(data):
    for conversation, item in enumerate(json.loads((data / "locomo.json").read_bytes())):
        history = item["conversation"]
        records = []
        sessions = sorted(int(s[8:]) for s in history if re.fullmatch(r"session_\d+", s))
        for n in sessions:
            key = f"session_{n}"
            for turn in history[key]:
                content = " ".join(str(turn.get(k) or "") for k in ("text", "query", "blip_caption"))
                text = f'{history[key + "_date_time"]} {turn["speaker"]}: {content}'
                records.append((turn["dia_id"], text))
        questions = [(f"{conversation}-{i}", q["question"], evidence_ids(q["evidence"]))
                     for i, q in enumerate(item["qa"]) if q["category"] != 5]
        yield records, questions


def longmem(data):
    for item in json.loads((data / "longmemeval_s_cleaned.json").read_bytes()):
        records = []
        history = zip(item["haystack_session_ids"], item["haystack_dates"], item["haystack_sessions"], strict=True)
        for sid, date, session in history:
            for turn in session:
                records.append((sid, f'{date} {turn["role"]}: {turn["content"]}'))
        qid = item["question_id"]
        gold = set() if qid.endswith("_abs") else set(item["answer_session_ids"])
        yield records, [(qid, item["question"], gold)]


def turns(block):
    if isinstance(block, list):
        for child in block:
            yield from turns(child)
    elif isinstance(block, dict):
        if block.get("role") and block.get("content"):
            yield f'{block["role"]}: {block["content"]}'
        elif "turns" in block:
            yield from turns(block["turns"])
        else:
            plans = sorted((int(k.split("-")[1]), k) for k in block if re.fullmatch(r"plan-\d+", k))
            for _, key in plans:
                yield from turns(block[key])


def beam(data, tier):
    import duckdb
    files = [data / "beam1.parquet"] if tier == "1m" else [data / "beam10.parquet", data / "beam10b.parquet"]
    conversation = 0
    for file in files:
        with duckdb.connect() as connection:
            count = connection.execute("select count(*) from read_parquet(?)", [str(file)]).fetchone()[0]
            for offset in range(count):
                chat, raw = connection.execute(
                    "select chat, probing_questions from read_parquet(?) limit 1 offset ?", [str(file), offset]
                ).fetchone()
                probes = ast.literal_eval(raw)
                records = [(str(i), text) for i, text in enumerate(turns(chat))]
                questions = [(f"{conversation}-{name}-{i}", q["question"], set())
                             for name, items in probes.items() for i, q in enumerate(items)]
                if not records or not questions:
                    raise ValueError(f"Missing BEAM content in {tier} {conversation}")
                yield records, questions
                conversation += 1


def evaluate(records, questions, cutoffs):
    # The numeric index is the only source ID available to retrieval. Map gold IDs after search.
    labels = [label for label, _ in records]
    with Archive() as archive:
        for i, (_, text) in enumerate(records):
            archive.add("test", i, i, text)
        archive.prepare("test")
        for qid, query, gold in questions:
            start = time.perf_counter()
            hits = archive.search("test", query, max(cutoffs))
            ms = (time.perf_counter() - start) * 1000
            row = dict(id=qid, ms=round(ms, 4), archive=len(labels), hits=len(hits),
                       utf8=sum(len(h["memory"].encode()) for h in hits),
                       missing=sorted(gold - set(labels)), gold=sorted(gold),
                       ranked=[h["id"] for h in sorted(hits, key=lambda h: h["rank"])])
            if gold and not row["missing"]:
                for k in cutoffs:
                    seen = {labels[i] for i in row["ranked"][:k]}
                    row[f"recall@{k}"] = len(seen & gold) / len(gold)
            yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--only", choices=["locomo", "longmemeval", "beam1m", "beam10m"])
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    cutoffs = (5, 16, 20, 200)
    loaders = dict(locomo=locomo, longmemeval=longmem, beam1m=lambda p: beam(p, "1m"), beam10m=lambda p: beam(p, "10m"))
    for name, loader in loaders.items():
        if args.only and name != args.only:
            continue
        rows = []
        with (args.output / f"{name}.jsonl").open("w", encoding="utf-8") as output:
            for records, questions in loader(args.data):
                for row in evaluate(records, questions, cutoffs):
                    print(json.dumps(row), file=output)
                    rows.append(row)
                output.flush()
        eligible = [r for r in rows if "recall@5" in r]
        result = dict(control="full archive BM25, before Mind and generation", questions=len(rows),
                      eligible=len(eligible), missing=sum(bool(r["missing"]) for r in rows),
                      without_gold=sum(not r["gold"] for r in rows),
                      p50_ms=round(statistics.median(r["ms"] for r in rows), 3),
                      mean_utf8=round(statistics.mean(r["utf8"] for r in rows)))
        for k in cutoffs:
            if eligible:
                key = f"recall@{k}"
                result[key] = round(100 * statistics.mean(r[key] for r in eligible), 2)
        print(name, result, flush=True)
        (args.output / f"{name}.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

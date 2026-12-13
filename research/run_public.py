"""Run the upstream question, prompt and judge functions with a source-linked memory client."""
import argparse
import ast
import asyncio
import hashlib
import json
import logging
import os
import re
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

import requests
from benchmarks.beam import run as beam
from benchmarks.common.llm_client import LLMClient
from benchmarks.locomo import run as locomo
from benchmarks.longmemeval import run as longmem
from budget import Ledger
from client import MemoryClient, CONSOLIDATE, SELECT


def endpoint(prefix):
    address = os.environ[prefix + "_BASE_URL"].rstrip("/")
    parsed = urlsplit(address)
    if parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost", "::1")):
        raise ValueError("Use an HTTPS or local endpoint")
    return address, {"Authorization": "Bearer " + os.environ[prefix + "_API_KEY"]}


class Provider(LLMClient):
    """Temperature-zero streaming provider with a local restart cache for public test inputs."""

    def __init__(self, cache, budget, ledger=None):
        self.ledger = ledger
        self.calls = []
        self.requests = []
        self.cache = cache
        self.cache.mkdir(parents=True, exist_ok=True)
        self.model = os.environ["BENCH_MODEL"]
        self.remaining = budget
        self.lock = threading.Lock()
        self.address, self.headers = endpoint("BENCH")

    def reserve(self, kind, digest):
        """Debit all remote requests before dispatch, including retries and embedding batches."""
        with self.lock:
            if self.remaining <= 0:
                raise RuntimeError("Reached the configured request budget")
            seq = self.ledger.reserve(kind, digest) if self.ledger else None
            self.remaining -= 1
            return seq

    def _run(self, system, user, structured):
        messages = [dict(role="system", content=system)] if system else []
        messages.append(dict(role="user", content=user))
        payload = dict(model=self.model, messages=messages, temperature=0, max_tokens=4096, stream=True)
        if os.environ.get("BENCH_THINKING") == "disabled":
            payload["thinking"] = {"type": "disabled"}
            payload["reasoning_effort"] = "none"
            payload["max_tokens"] = 12288
        digest = hashlib.sha256(json.dumps([self.address, payload, structured]).encode()).hexdigest()
        path = self.cache / (digest + ".json")
        kind = "consolidate" if system == CONSOLIDATE else "select" if system == SELECT else "judge" if structured else "answer"
        cached = path.is_file()
        self.requests.append(dict(kind=kind, digest=digest, cached=cached))
        if cached:
            return json.loads(path.read_bytes())
        seq = self.reserve(kind, digest)
        started, usage = time.perf_counter(), {}
        with requests.post(self.address + "/chat/completions", headers=self.headers, json=payload,
                           stream=True, timeout=120, allow_redirects=False) as response:
            if response.status_code != 200:
                raise RuntimeError(f"Model HTTP status {response.status_code}")
            fragments, complete, reasons, events = [], False, set(), set()
            for event in response.iter_lines():
                if not event.startswith(b"data:"):
                    continue
                data = event[5:].strip()
                if data == b"[DONE]":
                    break
                event_data = json.loads(data)
                events.update(event_data.keys())
                usage = event_data.get("usage") or usage
                for choice in event_data.get("choices", []):
                    reasons.add(choice.get("finish_reason"))
                    fragments.append(choice["delta"].get("content") or "")
                    if choice.get("finish_reason") == "stop":
                        complete = True
        ms = round(1000 * (time.perf_counter() - started))
        if self.ledger:
            self.ledger.finish(seq, ms, usage.get("prompt_tokens"), usage.get("completion_tokens"))
        self.calls.append(dict(kind=kind, seq=seq, ms=ms, prompt=usage.get("prompt_tokens"),
                               completion=usage.get("completion_tokens")))
        text = "".join(fragments).strip()
        if not complete or not text:
            raise RuntimeError(f"Incomplete model response, length {len(text)}, finish {reasons}, fields {events}")
        if structured:
            text = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text)
            value = json.loads(text)
            if not isinstance(value, dict):
                raise ValueError("Expected a JSON object")
        else:
            value = re.sub(r"<(?:mem_)?thinking>.*?</(?:mem_)?thinking>", "", text, flags=re.S).strip()
        path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
        return value

    async def generate(self, system, user, **kwargs):
        return await asyncio.to_thread(self._run, system, user, False)

    async def generate_structured(self, system, user, **kwargs):
        return await asyncio.to_thread(self._run, system, user, True)


    async def embed(self, texts):
        base, headers = endpoint("EMBED")
        payload = dict(model="text-embedding-v4", input=texts)
        digest = hashlib.sha256(json.dumps([base, payload]).encode()).hexdigest()
        seq = self.reserve("embed", digest)
        self.requests.append(dict(kind="embed", digest=digest, cached=False))
        start = time.perf_counter()
        response = await asyncio.to_thread(requests.post, base + "/embeddings", headers=headers,
                                           json=payload, timeout=120, allow_redirects=False)
        if response.status_code != 200:
            raise RuntimeError(f"Embedding HTTP status {response.status_code}")
        result = response.json()
        ms = round(1000 * (time.perf_counter() - start))
        tokens = (result.get("usage") or {}).get("prompt_tokens")
        if self.ledger:
            self.ledger.finish(seq, ms, tokens, 0)
        self.calls.append(dict(kind="embed", seq=seq, ms=ms, prompt=tokens, completion=0))
        return [item["embedding"] for item in sorted(result["data"], key=lambda x: x["index"])]


def beam_data(data, tier):
    import duckdb
    paths = ["beam1.parquet"] if tier == "1M" else ["beam10.parquet", "beam10b.parquet"]
    for filename in paths:
        with duckdb.connect() as connection:
            cursor = connection.execute("SELECT chat, probing_questions FROM read_parquet(?)", [str(data / filename)])
            while (row := cursor.fetchone()) is not None:
                yield dict(chat=row[0], probing_questions=ast.literal_eval(row[1]))


async def ingest(name, item, client, user):
    """Admit only dialogue and timestamps. Do not import annotated evidence IDs."""
    if name == "locomo":
        convo = item["conversation"]
        sessions = locomo.get_sorted_sessions(convo)
        for _, day, turns in sessions:
            for messages in locomo.session_to_chunks(turns, convo["speaker_a"], convo["speaker_b"]):
                await client.add(messages, user, timestamp=locomo.locomo_date_to_epoch(day))
        return sessions[-1][1]
    if name == "longmemeval":
        for _, day, turns in longmem.sort_sessions_chronologically(item):
            for pair in longmem.pair_turns(turns):
                await client.add(pair, user, timestamp=longmem.parse_longmemeval_date(day))
    else:
        for turns in beam.parse_beam_chat(item["chat"]):
            timestamp = beam.get_time_anchor_epoch(turns)
            for chunk in beam.batch_to_chunks(turns):
                await client.add(chunk, user, timestamp=timestamp)
    return None


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("dataset", choices=["locomo", "longmemeval", "1M", "10M"])
    parser.add_argument("--index", type=int, nargs="+")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--mode", choices=["active", "control"], default="active")
    parser.add_argument("--policy", choices=["strict", "bounded", "adaptive"], default="strict",
                        help="Opt-in public QA variants. Keep the original selector for strict replication.")
    parser.add_argument("--retriever", choices=["bm25", "text-embedding-v4"], required=True)
    parser.add_argument("--max-new-requests", type=int, required=True)
    parser.add_argument("--ledger", type=Path, help="Share the total new request limit across workers and retries")
    parser.add_argument("--sample", type=Path, help="JSON array of history-question stems selected before running")
    args = parser.parse_args()
    if args.mode == "control" and args.policy != "strict":
        parser.error("Selection policy requires active mode")
    selected = set(json.loads(args.sample.read_bytes())) if args.sample else None
    ledger = Ledger(args.ledger, args.max_new_requests) if args.ledger else None
    name = args.dataset
    if name in ("1M", "10M"):
        data = beam_data(args.data, name)
    else:
        file = "locomo.json" if name == "locomo" else "longmemeval_s_cleaned.json"
        data = json.loads((args.data / file).read_bytes())
    llm = Provider(args.output / "responses", args.max_new_requests, ledger)
    label = "active-v4" if args.mode == "active" else "control"
    if args.policy != "strict":
        label += "-" + args.policy
    folder = args.output / (name + "-" + label + "-" + args.retriever + "-" + hashlib.sha256(llm.model.encode()).hexdigest()[:12])
    folder.mkdir(exist_ok=True)
    for idx, item in enumerate(data):
        if args.index and idx not in args.index:
            continue
        if name == "locomo":
            questions = [(i, q) for i, q in enumerate(item["qa"]) if q["category"] != 5]
        elif name == "longmemeval":
            questions = [(0, item)]
        else:
            questions = list(enumerate(beam.extract_probing_questions(item)))
        for qi, question in questions[:args.limit]:
            if selected is not None and f"{idx}-{qi}" not in selected:
                continue
            llm.calls.clear()
            llm.requests.clear()
            destination = folder / f"{idx}-{qi}.json"
            if destination.exists():
                continue
            user = f"{name}-{idx}-{qi}"
            with MemoryClient(llm if args.mode == "active" else None,
                              llm.embed if args.retriever == "text-embedding-v4" else None, policy=args.policy) as client:
                date = await ingest(name, item, client, user)
                if args.policy != "adaptive":
                    await client.flush()
                common = dict(user_id=user, mem0=client, answerer=llm, judge_llm=llm, cutoffs=[200], top_k=200,
                              predict_only=False, logger=logging.getLogger("runner"))
                if name == "locomo":
                    result = await locomo.process_question(question, qi, idx, reference_date_human=date,
                                                           user_profile=None, evidence_lookup=None, **common)
                elif name == "longmemeval":
                    result = await longmem.process_question_answerer(question, user_profile=None, **common)
                else:
                    result = await beam.process_question(question, qi, name, idx, **common)
                source = result.pop("retrieval")
                result["retrieved_ids"] = [r["id"] for r in source["search_results"]]
                result["model"] = llm.model
                result["trace"] = client.trace
                result["retriever"] = args.retriever
                result["mode"] = args.mode
                result["policy"] = args.policy
                result["calls"] = llm.calls
                result["requests"] = llm.requests
                destination.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
                print(user, result["cutoff_results"]["top_200"].get("score"), len(result["retrieved_ids"]),
                      "remaining", llm.remaining, flush=True)


if __name__ == "__main__":
    asyncio.run(main())

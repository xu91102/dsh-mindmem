"""Evaluate prepared visible snapshots using Appendix C denominators and Appendix E decoding limits."""
import argparse
import json
import os
from collections import Counter
from pathlib import Path

from protocol import assemble
from train import GENERATE, SELECT, chat, prepare

COUNTS = {"FR": 143, "WC": 33, "RR": 47, "RoR": 52, "PI": 35}
DIRECT = "Use only the supplied historical evidence. Answer directly. If the facts are missing say you do not know."
SMR = (
    "Use the private rubric to check whether the reply observably applies a detail or constraint from history "
    "that the current request alone cannot supply. Generic empathy and mere repetition do not qualify. "
    'Return JSON {"recalled":true,"evidence":"exact span from reply","reason":"brief rubric justification"}.'
)
QA = (
    "Does the answer state all required facts? Accept semantic equivalents. Abstention, refusal or missing facts fail. "
    "Return yes or no only."
)


def rate(values):
    return 100 * sum(values) / len(values) if values else None


def measure(rows, complete=True):
    """Separate question-level DQA from probe-level SMR and the paired FR/WC diagnostic."""
    counts = Counter(r["dimension"] for r in rows)
    if not set(counts) <= COUNTS.keys() or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Invalid probe dimensions or duplicate IDs")
    linked = [r for r in rows if r["dimension"] in {"FR", "WC"}]
    direct = [score for row in linked for score in row["dqa"]]
    if any(type(s) is not bool for s in direct + [r["realized"] for r in rows]):
        raise ValueError("Invalid nonbinary judgment")
    if complete and (counts != COUNTS or len(direct) != 511 or not all(r["dqa"] for r in linked)):
        raise ValueError("Incomplete MemReal-Bench split")
    known = [r for r in linked if r["dqa"] and all(r["dqa"])]
    paired = rate([r["realized"] for r in linked])
    return dict(probes=len(rows), questions=len(direct), SMR=rate([r["realized"] for r in rows]),
                DQA=rate(direct), gap=rate(direct) - paired if direct else None,
                realization=rate([r["realized"] for r in known]), known=len(known),
                dimensions={dim: rate([r["realized"] for r in rows if r["dimension"] == dim]) for dim in COUNTS})


def answer(row, mode, direct, invoke):
    """The selector and generator see only the public inputs and the visible source snapshot."""
    sample = prepare({**row, "target": {"tau": "evaluation", "S": [], "V": []}})
    frame = json.loads(sample["prompt"])
    if len(frame["candidates"]) > 20 or len(frame["context"]) > 10 or (direct and frame["context"]):
        raise ValueError("Invalid candidate or dialogue window")
    body = dict(sample["current"])
    if mode == "active":
        decision = json.loads(invoke("SELECTOR", SELECT, frame, 1536))
        sources = assemble(sample, decision, 16)
        body.update(tau=decision["tau"], states=[sample["selected"][i] for i in decision["S"]])
    elif mode == "dense":
        sources = list(sample["candidates"].values())[:16]
    else:
        sources = []
        body["context"] = []
    body["episodes"] = [dict(key=k, **sample["quotes"][k]) for k in sources]
    return invoke("GENERATOR", DIRECT if direct else GENERATE, body, 2048), sources


def probe(row, mode, invoke):
    """Keep the system identity out of the judge input and the annotations out of both model requests."""
    response, sources = answer(row, mode, False, invoke)
    view = dict(task=row["frame"]["task"], gold=row["gold"], response=response)
    verdict = json.loads(invoke("JUDGE", SMR, view, 4096))
    if type(verdict["recalled"]) is not bool:
        raise ValueError("Invalid SMR verdict")
    if verdict["recalled"] and (not verdict["evidence"] or verdict["evidence"] not in response):
        raise ValueError("Unsupported judge citation")
    direct, details = [], []
    for item in row["dqa"]:
        result, ids = answer(item, mode, True, invoke)
        view = dict(question=item["frame"]["task"], expected=item["answer_points"],
                    alternatives=item.get("paraphrases", []), response=result)
        score = invoke("JUDGE", QA, view, 5).lower().strip()
        if score not in ("yes", "no"):
            raise ValueError("Invalid DQA verdict")
        direct.append(score == "yes")
        details.append(dict(answer=result, sources=ids))
    return dict(id=row["id"], dimension=row["dimension"], realized=verdict["recalled"],
                dqa=direct, reply=response, sources=sources, verdict=verdict, answers=details)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--mode", choices=["active", "dense", "no-memory"], required=True)
    args = parser.parse_args()
    samples = [json.loads(line) for line in args.input.read_text(encoding="utf-8").splitlines()]
    measure([dict(id=x["id"], dimension=x["dimension"], realized=False, dqa=[False] * len(x["dqa"])) for x in samples])
    os.environ.setdefault("JUDGE_MODEL", "deepseek-v4-flash")
    results = []
    with args.output.open("x", encoding="utf-8") as handle:
        for row in samples:
            result = probe(row, args.mode, chat)
            print(json.dumps(result, ensure_ascii=False), file=handle, flush=True)
            results.append(result)
    print(json.dumps(measure(results)))


if __name__ == "__main__":
    main()

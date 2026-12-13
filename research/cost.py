"""Count calls from the dataset structure. This command never contacts providers."""
import argparse
import json
import math
from pathlib import Path

from run_public import beam_data, beam, locomo, longmem


def summarize(batches):
    totals = dict(histories=0, records=0, questions=0, consolidate=0, select=0, answer=0, judge=0, embeddings=0)
    for turns, questions, grades in batches:
        totals["histories"] += 1
        totals["records"] += turns
        totals["questions"] += questions
        totals["consolidate"] += math.ceil(turns / 10)
        totals["select"] += questions
        totals["answer"] += questions
        totals["judge"] += grades
        totals["embeddings"] += math.ceil(turns / 10) + questions
    totals["minimum_chat"] = sum(totals[k] for k in ("consolidate", "select", "answer", "judge"))
    return totals


def counts(root):
    def lo():
        for item in json.loads((root / "locomo.json").read_bytes()):
            conversation = item["conversation"]
            count = sum(len(chunk) for _, _, turns in locomo.get_sorted_sessions(conversation)
                        for chunk in locomo.session_to_chunks(turns, conversation["speaker_a"], conversation["speaker_b"]))
            n = sum(q["category"] != 5 for q in item["qa"])
            yield count, n, n

    def lm():
        for item in json.loads((root / "longmemeval_s_cleaned.json").read_bytes()):
            yield sum(len(pair) for _, _, turns in longmem.sort_sessions_chronologically(item)
                      for pair in longmem.pair_turns(turns)), 1, 1

    def ledger(size):
        for item in beam_data(root, size):
            count = sum(len(chunk) for turns in beam.parse_beam_chat(item["chat"]) for chunk in beam.batch_to_chunks(turns))
            questions = beam.extract_probing_questions(item)
            yield count, len(questions), sum(len(beam.extract_rubric_nuggets(q)) for q in questions)

    return {k: summarize(g) for k, g in (("locomo", lo()), ("longmemeval", lm()),
                                          ("beam1m", ledger("1M")), ("beam10m", ledger("10M")))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    print(json.dumps(counts(parser.parse_args().data), indent=2))

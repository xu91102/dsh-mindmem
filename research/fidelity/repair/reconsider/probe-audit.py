"""Recount supplied failures separately. Check equal inputs, all trials, and both diagnosis versions."""
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
if not __debug__ or len(sys.argv) > 2:
    raise SystemExit('Run probe-audit.py [PROBE_RESULTS] without -O.')
codes = dict(before='de38f8233c9d50e8eba44dd6e1177320558cdade1b46aaf5a85f4f7b597e82a1',
             current='206292e4aa3eef954c5a28c9d87cfe93abf864ccf008d10dd9d92449b2021be6')
empty = hashlib.sha256(b'').hexdigest()
manifest = json.loads((HERE / 'cases.json').read_text())['cases']
seeds = json.loads((HERE / 'failures.json').read_text())
cases = {c['project']: c['id'] for c in manifest}
report = Path(sys.argv[1]) if len(sys.argv) == 2 else HERE / 'probe-results.jsonl'
pairs = defaultdict(dict)
inputs, requests, decoded, verdicts = {}, {}, {}, {}
for line in report.read_text().splitlines():
    row = json.loads(line)
    project, trial, version = row['project'], row['trial'], row['variant']
    pair = pairs[project, trial]
    assert type(trial) is int and trial in range(3) and version not in pair and row['code'] == codes[version]
    seed = json.dumps(seeds[cases[project]], ensure_ascii=False, separators=(',', ':')).encode()
    assert row['seed'] == hashlib.sha256(seed).hexdigest()
    for key in ('input', 'source', 'prompt', 'answer', 'seed', 'edit'):
        if key != 'edit' or row[key] is not None:
            assert len(row[key]) == 64 and bytes.fromhex(row[key]).hex() == row[key]
    shared = row['source'], row['input']
    assert inputs.setdefault(project, shared) == shared
    assert row['prompt'] == requests.setdefault((project, version), row['prompt'])
    assert row['verdict'] in ('invalid edit', 'passed', 'regression failed', 'syntax error', 'unsupported call', 'unsupported import')
    assert row['edit'] or row['verdict'] == 'invalid edit'
    assert type(row['reviewed']) is bool and type(row['cited']) is bool
    assert not row['cited'] or row['reviewed']
    if row['answer'] == empty:
        assert row['edit'] is None and not row['reviewed']
    if row['edit'] == row['seed']:
        assert row['verdict'] == 'regression failed'
    decoded_row = row['edit'], row['reviewed'], row['cited']
    assert decoded.setdefault((row['prompt'], row['answer']), decoded_row) == decoded_row
    assert verdicts.setdefault((project, row['edit']), row['verdict']) == row['verdict']
    if version == 'current':
        assert row['moved'] == 'later'
    cost = row['cost']
    assert cost['model'] == 'workbuddy/hy4flash-free' and cost['stage'] == 'select'
    assert 0 <= cost.get('reasoning', 0) <= cost['output'] <= 4096
    assert cost.get('unavailable') in (None, 'timeout', 'gateway')
    if cost.get('unavailable') or cost.get('truncated'):
        assert row['answer'] == empty and row['edit'] is None
    pair[version] = row
assert len(pairs) == 48 and len(inputs) == 16 and all(set(p) == set(codes) for p in pairs.values())
assert all(requests[p, 'before'] != requests[p, 'current'] for p in cases)


def passed(row):
    return row['verdict'] == 'passed'


def summarize(group):
    difference = Counter()
    for (project, _), pair in group.items():
        difference[project] += passed(pair['current']) - passed(pair['before'])
    for name in codes:
        rows = [pair[name] for pair in group.values()]
        trials = [sum(passed(r) for r in rows if r['trial'] == i) for i in range(3)]
        print(name, len(rows), 'trials', trials, dict(Counter(r['verdict'] for r in rows)),
              'identical to seed', sum(r['edit'] == r['seed'] for r in rows),
              'reviewed', sum(r['reviewed'] for r in rows), 'cited', sum(r['cited'] for r in rows),
              'interruptions', dict(Counter(r['cost'].get('unavailable') or 'length' for r in rows
                                            if r['cost'].get('unavailable') or r['cost'].get('truncated'))))
    w, l = (sum(sign * value > 0 for value in difference.values()) for sign in (1, -1))
    p = min(1, 2 * sum(math.comb(w+l, i) for i in range(min(w, l)+1)) / 2**(w+l))
    print('Current project wins, losses, ties, two-sided p', w, l, len(difference)-w-l, p, dict(sorted(difference.items())))


summarize(pairs)
print('Pairs without interruptions or length stops')
summarize({k: pair for k, pair in pairs.items()
           if all(not (r['cost'].get('unavailable') or r['cost'].get('truncated')) for r in pair.values())})

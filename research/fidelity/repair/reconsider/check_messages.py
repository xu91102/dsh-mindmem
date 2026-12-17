"""Supplementary h11 replay on private graded edits. Does not feed the primary score."""
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from worker import CASES, RECONSIDER, check, run

if not (__debug__ and RECONSIDER and sys.prefix != sys.base_prefix):
    raise SystemExit('Use the prepared CPython 3.12 environment with reconsider enabled.')
root = Path(sys.prefix).parent
case, = (c for c in CASES if c['project'] == 'h11')


def with_message(end):
    extra = f"""
for status in (199, 1000):
    try:
        h11.Response(status_code=status, headers=[])
    except h11.LocalProtocolError as exc:
        assert '[200, {end})' in str(exc)
    else:
        raise AssertionError
"""
    return dict(case, test=case['test'] + '\n' + extra)


source = root / 'upstream' / case['project']
assert run(source / case['fixed'], with_message(1000)['test'])
guard = dict(first=220, last=220, replacement='        if not (200 <= self.status_code < 1000):')
assert check(root, with_message(600), 0, guard, []) == 'passed'
assert check(root, with_message(1000), 0, guard, []) == 'regression failed'
counts = Counter()
outcomes = {}
for store in json.loads((root / 'results.json').read_text())['records']:
    if store['project'] != 'h11':
        continue
    path = root / 'live' / f"{store['arm']}-h11-{store['trial']}" / 'rows.jsonl'
    for raw, task in zip(path.read_text().splitlines(), store['rows'], strict=True):
        last = task['attempts'][-1]
        if last['verdict'] != 'passed':
            continue
        patch = json.loads(raw)['attempts'][-1]['patch']
        key = hashlib.sha256(json.dumps(patch, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()
        assert key == last['edit']
        if key not in outcomes:
            matches = [end for end in (600, 1000) if check(root, with_message(end), 0, patch, []) == 'passed']
            outcomes[key] = str(matches[0]) if len(matches) == 1 else 'other'
        counts[store['arm'], task['phase'], outcomes[key]] += 1

print('Accepted h11 edit digests and reported bounds', outcomes)
print('Passing rows by arm, phase and reported bound', sorted(counts.items()))

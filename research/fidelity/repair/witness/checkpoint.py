"""Inventory the stopped transfer study without issuing requests or changing any job directory."""
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'observed'))
from usage import read


def inventory(directory):
    manifest = json.loads(Path(__file__).with_name('cases.json').read_text())
    arms = ('mindmem', 'previous', 'default', 'coding')
    expected = [f"{arm}-{case['project']}-{t}" for t in range(3) for case in manifest['cases'] for arm in arms]
    assert len(set(expected)) == len(expected) == 720
    finished = {}
    partial = {}
    missing = []
    aggregate = Counter()
    for name in expected:
        folder = directory / name
        log = directory / (name + '.log')
        if not folder.exists():
            assert not log.exists()
            missing.append(name)
            continue
        rows = folder / 'rows.jsonl'
        costs = read(folder / 'calls.sqlite', reserved=True)
        if (folder / 'done.json').is_file():
            assert len(rows.read_bytes().splitlines()) == 1
            assert costs and all(c['model'] == 'workbuddy/deepseek-v4.1-flash' for c in costs)
            finished[name] = hashlib.sha256(rows.read_bytes()).hexdigest()
            continue
        assert not rows.exists() and 'Local gateway returned HTTP 429' in log.read_text()
        # The final ledger reservation has no reported usage. No task reached a completed first draft.
        assert costs[-1] is None and all(c and c['model'] == 'workbuddy/deepseek-v4.1-flash' for c in costs[:-1])
        assert len(costs) <= (2 if name.startswith('previous-') else 3)
        aggregate.update(requests=len(costs), rateLimit=1)
        for c in costs[:-1]:
            aggregate.update(input=c['input'], output=c['output'], cachedInput=c.get('cachedInput', 0),
                             unavailable=int(bool(c.get('unavailable'))))
        partial[name] = dict(consumed=len(costs), priorUnavailable=sum(bool(c.get('unavailable')) for c in costs[:-1]),
                             ledger=hashlib.sha256((folder / 'calls.sqlite').read_bytes()).hexdigest())
    assert set(p.name for p in directory.iterdir() if p.is_dir()) == finished.keys() | partial.keys()
    return dict(planned=len(expected), completed=finished, http429=partial, unstarted=missing, incompleteUsage=aggregate)


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) != 2:
        raise SystemExit('Run checkpoint.py PRIVATE_TRANSFER_FOLDER without -O.')
    print(json.dumps(inventory(Path(sys.argv[1])), indent=2))

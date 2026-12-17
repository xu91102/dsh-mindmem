"""Summarize private ledgers, retaining unavailable calls without payloads or local paths."""
import json
import sqlite3
import sys
from collections import Counter
from pathlib import Path


def read(path, *, reserved=False):
    db = sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)
    try:
        return [None if reserved and row[0] is None else json.loads(row[0]) for row in db.execute('SELECT cost FROM attempts ORDER BY id')]
    finally:
        db.close()


def summarize(directory, report):
    records = report['records']
    projects = {row['project'] for row in records}
    assert projects and len(report['results']) == 4
    checkpoint = report.get('interim')
    if checkpoint:
        assert checkpoint['completed'] == len(records) < checkpoint['planned'] and 'uninterrupted' in report
    else:
        assert len(records) == len(projects) * 3 * 4
    transfer = 'uninterrupted' in report
    totals = {arm: [Counter() for _ in range(3)] for arm in report['results']}
    seen = set()
    for row in records:
        arm, trial = row['arm'], row['trial']
        assert trial in (0, 1, 2) and arm in totals
        key = f"{arm}-{row['project']}-{trial}"
        assert key not in seen
        seen.add(key)
        folder = directory / key
        done = json.loads((folder / 'done.json').read_text())
        assert all(done[k] == row[k] for k in ('arm', 'project', 'trial'))
        costs = read(folder / 'calls.sqlite')
        assert len(costs) == done['calls']
        for c in costs:
            allowed = ('timeout', 'gateway', None)
            if c.get('fromInterruptedLedger'):
                assert transfer
                allowed = ('timeout', 'gateway', 'rateLimit', 'lostReply')
            assert c['model'] == report['model'] and c.get('unavailable') in allowed
        token_in = sum(c['input'] for c in costs)
        token_out = sum(c['output'] for c in costs)
        cached = sum(c.get('cachedInput', 0) for c in costs)
        assert token_in + token_out == done['tokens'] and cached == done['cached']
        if not transfer:
            assert all(done[k] == row[k] for k in ('tokens', 'calls', 'cached'))
        unavailable = Counter(c['unavailable'] for c in costs if c.get('unavailable'))
        assert unavailable.total() == (row['interrupted'] if transfer else sum(r['unavailable'] for r in row['rows']))
        totals[arm][trial].update({k: unavailable[k] for k in ('rateLimit', 'lostReply') if unavailable[k]})
        totals[arm][trial].update(stores=1, requests=len(costs), input=token_in, output=token_out,
                                  cachedInput=cached, timeout=unavailable['timeout'], gateway=unavailable['gateway'])
    assert seen == {p.parent.name for p in directory.glob('*/done.json')}
    if not checkpoint:
        for rows in totals.values():
            assert all(r['stores'] == len(projects) for r in rows)
    return totals


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit('Run usage.py PRIVATE_RUN_FOLDER VERIFIED_PUBLIC_REPORT without -O.')
    print(json.dumps(summarize(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text())), indent=2))

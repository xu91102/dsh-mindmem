"""Read verified public reports. Count discordant pairs and repeat outcomes without calling a model."""
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

ARMS = ('mindmem', 'previous', 'default', 'coding')


def first(row):
    return row['attempts'][0]['verdict'] == 'passed'


def passed(row):
    return row['attempts'][-1]['verdict'] == 'passed'


def contrast(pairs, arm, measure):
    diff = Counter()
    gains = losses = 0
    for (project, *_), row in pairs.items():
        delta = measure(row['mindmem']) - measure(row[arm])
        diff[project] += delta
        gains += delta > 0
        losses += delta < 0
    w = sum(x > 0 for x in diff.values())
    l = sum(x < 0 for x in diff.values())
    p = min(1, 2 * sum(math.comb(w+l, i) for i in range(min(w, l)+1)) / 2**(w+l))
    return dict(gains=gains, losses=losses, projects=[w, l, len(diff)-w-l], p=p)


def repeats(pairs):
    for arm in ARMS:
        count = Counter()
        for (project, trial, key, phase), row in pairs.items():
            if phase != 'repeat':
                continue
            baseline = pairs[project, trial, key, 'initial'][arm]
            replay = row[arm]
            assert baseline['input'] == replay['input']
            if not passed(baseline):
                count['lostBoth'] += 1
                count['firstAfterLoss'] += first(replay)
                continue
            count['passedBefore'] += 1
            count['listed'] += baseline['saved']
            count['visible'] += replay['visible']
            count['firstAfterPass'] += first(replay)
            count['sameEditPass'] += first(replay) and replay['attempts'][0]['edit'] == baseline['attempts'][-1]['edit']
        print(arm, dict(count))


def cold_attempts(arm, row):
    assert row['phase'] == 'initial' and row['chars'] == 0
    for i, attempt in enumerate(row['attempts']):
        context = attempt.get('context', {})
        if 'retry' not in context:
            yield attempt
            continue
        assert arm == 'mindmem' and i == 1 and row['observed']['retry']['cases'] == 0
        assert not row['observed']['retry']['issued'] and not row['observed']['retry']['delivered']
        assert context['retry'] == {'chars': 0, 'digest': hashlib.sha256(b'').hexdigest()}
        yield {**attempt, 'context': {k: v for k, v in context.items() if k != 'retry'}}


def verify(path):
    data = json.loads(Path(path).read_text())
    transfer = 'uninterrupted' in data
    pairs = defaultdict(dict)
    interrupted = set()
    for entry in data['records']:
        arm = entry['arm']
        group = entry['project'], entry['trial']
        for row in ([entry] if transfer else entry['rows']):
            key = (*group, row['id'], row.get('phase', 'transfer'))
            assert arm not in pairs[key]
            pairs[key][arm] = row
            if row.get('unavailable') or row.get('interrupted'):
                interrupted.add(group)
    for key, rows in pairs.items():
        assert set(rows) == set(ARMS) and len({r['input'] for r in rows.values()}) == 1
        if key[-1] == 'initial':
            common = list(cold_attempts('mindmem', rows['mindmem']))
            assert all(list(cold_attempts(arm, r)) == common for arm, r in rows.items())
    print(Path(path).name, len(pairs), 'pairs, interrupted project-trials', len(interrupted))
    if transfer:
        print('Selection', dict(Counter(r['mindmem'].get('transferStatus', 'unrecorded') for r in pairs.values())))
    else:
        repeats(pairs)
    # Exclude a whole store if any of its turns failed to receive a response, including a prior write.
    complete = {k: v for k, v in pairs.items() if k[:2] not in interrupted}
    for scope, group in [('all', pairs), ('uninterrupted', complete)]:
        if scope != 'all' and not interrupted:
            continue
        for arm in ARMS:
            counts = tuple(sum(metric(r[arm]) for r in group.values()) for metric in (first, passed))
            if scope == 'all' or transfer:
                stats = data['results' if scope == 'all' else scope][arm]
                totals = [stats['total']] if transfer else stats
                assert counts == tuple(sum(t[k] for t in totals) for k in ('first', 'passed'))
            print(scope, arm, len(group), counts)
        if transfer:
            hints = [r for r in group.values() if r['mindmem']['chars']]
            print(scope, 'with MindMem advice', len(hints),
                  {a: (sum(first(r[a]) for r in hints), sum(passed(r[a]) for r in hints)) for a in ARMS})
        for arm in ARMS[1:]:
            result = contrast(group, arm, first)
            if not transfer and scope == 'all':
                reported = data['contrasts'][arm]
                assert result['projects'] == [reported[k] for k in ('wins', 'losses', 'ties')]
                assert math.isclose(result['p'], reported['p'])
            print(scope, arm, 'first', result, 'within two', contrast(group, arm, passed))


if __name__ == '__main__':
    if not __debug__ or not sys.argv[1:]:
        raise SystemExit('Run without -O and provide one or more report paths after --verify.')
    for report in sys.argv[1:]:
        verify(report)

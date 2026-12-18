"""Recount the free-draft study after score.ts --verify. Never mix in the seeded failures.

Run audit.py --sources or audit.py [REPORT_DIRECTORY] without -O. An external
run directory with live/ can export sdk-status.json via the revision auditor.
Public verification needs only results.json, usage.json and sdk-status.json.
"""
import hashlib
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from revision.audit import ARMS, cold_attempts, contrast, first, passed, read, sdk_calls


def sources():
    def normalize(name):
        return re.sub('[-_.]+', '-', name).lower()

    history = ('', 'patches', 'recovery', 'context', 'trust', 'path', 'calls', 'contrast',
               'conditions', 'observed', 'witness', 'local', 'revision')
    old = {normalize(c['project']) for p in history for c in read(HERE.parent / p / 'cases.json')['cases']}
    old.add('benedict')
    manifest = read(HERE / 'cases.json')
    cases = manifest['cases']
    new = {normalize(c['project']) for c in cases}
    assert len(old) == 298 and len(cases) == len(new) == 16 and old.isdisjoint(new)
    assert all(len(c['targets']) == 1 for c in cases)
    pins = {c['project'] + '@' + v for c in cases for v in (c['fixed'], c['targets'][0]['version'])}
    assert len(pins) == 32 and pins == set(manifest['archives'])
    failures = read(HERE / 'failures.json')
    assert len(failures) == 16 and set(failures) == {c['id'] for c in cases}
    for case in cases:
        line = case['targets'][0]['line']
        edit = failures[case['id']]
        assert max(1, line - 24) <= edit['first'] <= edit['last'] <= min(line + 24, edit['first'] + 3)
        assert len(edit['replacement']) <= 800 and len(edit['replacement'].splitlines()) <= 6
    print('Distinct projects', len(new), 'historical', len(old), 'pinned releases', len(pins))
    return {c['project']: c for c in cases}


def grade(rows):
    return dict(jobs=len(rows), first=sum(map(first, rows)), passed=sum(map(passed, rows)),
                attempts=sum(len(r['attempts']) for r in rows))


def recovery(stores):
    """A later first pass after two failures does not establish that the model used retained history."""
    losses = [(a, b) for a, b in stores if not passed(a)]
    edits = [(a['attempts'][0]['edit'], b['attempts'][0]['edit']) for a, b in losses]
    comparable = [(x, y) for x, y in edits if x and y]
    return dict(unresolved=len(losses), repeatFirstAfterLoss=sum(first(b) for _, b in losses),
                comparable=len(comparable), sameFailedEdit=sum(x == y for x, y in comparable))


def duplicates(rows):
    """Compare effective edit hashes within a task. Null drafts have no comparable edit."""
    failed = [r['attempts'] for r in rows if not first(r)]
    comparable = [(a, b) for a, b in failed if a['edit'] and b['edit']]
    return sum(a['edit'] == b['edit'] for a, b in comparable), len(comparable), len(failed)


def retry_rate(rows):
    same, compared, failed = duplicates(rows)
    rate = f'{same / compared:.1%}' if compared else 'n/a'
    return f'{same}/{compared} ({rate}, {failed} first failures)'


def trial_stats(entries, spent, reported):
    stores = [e['rows'] for e in entries]
    initial, repeat = zip(*stores, strict=True)
    rows = [r for pair in stores for r in pair]
    stats = grade(rows)
    cold, warm = grade(initial), grade(repeat)
    stats.update(cold=cold, initial=cold, backport=grade([]), warm=warm, repeated=warm, repeat=warm['first'],
                 projects=[sum(map(first, pair)) for pair in stores], **recovery(stores))
    stats.update(firstFailures=len(rows) - stats['first'], rescued=stats['passed'] - stats['first'],
                 eligible=cold['passed'], repeatedSuccess=sum(passed(a) and first(b) for a, b in stores),
                 unavailable=sum(r['unavailable'] for r in rows), requests=sum(e['calls'] for e in entries))
    for field in ('tokens', 'cached', 'reasoning', 'shared', 'truncated'):
        stats[field] = sum(e[field] for e in entries)
    assert all(stats[k] == reported[k] for k in stats)
    assert spent['stores'] == len(entries) and spent['requests'] == stats['requests']
    assert spent['gateway'] + spent['timeout'] == stats['unavailable']
    assert spent['input'] + spent['output'] == stats['tokens'] and spent['cachedInput'] == stats['cached']
    assert stats['reasoning'] <= spent['output']
    return stats


def matched(stores, arm, scope):
    # Only the payer counts shared cold calls. Its first-row outages or trajectory-wide
    # length stops might be unrelated, but the public records cannot always separate them.
    chosen = []
    for group in stores.values():
        payer, = [e for e in group.values() if not e['shared']]
        pair = group['mindmem'], group[arm]
        if scope != 'all':
            if payer['rows'][0]['unavailable'] or any(r['unavailable'] for e in pair for r in e['rows']):
                continue
            if scope == 'clean' and any(e['truncated'] for e in (*pair, payer)):
                continue
        chosen.append(pair)
    print(arm, scope, 'projects', len({a['project'] for a, _ in chosen}), 'paired stores', len(chosen))
    for i, name in enumerate(('mindmem', arm)):
        group = [pair[i]['rows'] for pair in chosen]
        total = grade([r for rows in group for r in rows])
        repeat = grade([b for _, b in group])
        after_loss = [b for a, b in group if not passed(a)]
        print(' ', name, total, 'repeat', repeat, 'after unresolved initial', recovery(group),
              'repeat within two after loss', sum(map(passed, after_loss)))
    # Cold retries are shared. On repeats, two first failures may still involve different edits.
    failed = [(a['rows'][1], b['rows'][1]) for a, b in chosen if not first(a['rows'][1]) and not first(b['rows'][1])]
    same = [(a, b) for a, b in failed if a['attempts'][0]['edit'] and a['attempts'][0]['edit'] == b['attempts'][0]['edit']]
    for label, group in [('both failed first', failed), ('same non-null failed edit', same)]:
        print('  repeat', label, 'pairs and recoveries', len(group), sum(passed(a) for a, _ in group),
              sum(passed(b) for _, b in group))


def validate_edits(records):
    """A single target per project makes proposal normalization and verdicts comparable."""
    effective, checked = {}, {}
    for store in records:
        project = store['project']
        for row in store['rows']:
            for attempt in row['attempts']:
                proposed, edit, verdict = (attempt[field] for field in ('proposed', 'edit', 'verdict'))
                assert (proposed is None) == (edit is None)
                assert edit is not None or verdict == 'invalid edit'
                assert effective.setdefault((project, proposed), edit) == edit
                assert checked.setdefault((project, edit), verdict) == verdict


def audit(data, usage, cases):
    assert data['model'] == 'workbuddy/hy4flash-free'
    assert list(cases) == data['projects'] and len(data['records']) == 192
    assert set(data['results']) == set(usage) == set(ARMS)
    for name in ('cases.json', 'failures.json', 'requirements.txt', 'protocol.md'):
        assert data['versions']['research/fidelity/repair/reconsider/' + name] == hashlib.sha256((HERE / name).read_bytes()).hexdigest()
    validate_edits(data['records'])
    stores = defaultdict(dict)
    pairs = defaultdict(dict)
    inputs = {}
    for entry in data['records']:
        arm, project, trial = entry['arm'], entry['project'], entry['trial']
        unit = project, trial
        assert arm in ARMS and arm not in stores[unit] and trial in range(3)
        stores[unit][arm] = entry
        assert [r['phase'] for r in entry['rows']] == ['initial', 'repeat']
        for row in entry['rows']:
            assert row['id'] == cases[project]['id'] and row['input'] == inputs.setdefault(project, row['input'])
            assert len(row['attempts']) == 2 - first(row)
            pairs[project, trial, row['phase']][arm] = row
        actor = sum(len(r['attempts']) for r in entry['rows'])
        assert entry['counters']['actor'] == actor
        extra = 2 if arm in ('default', 'coding') else 0
        assert entry['calls'] + entry['shared'] == actor + sum(entry['counters'].values()) + extra
    assert len(stores) == 48 and len(pairs) == 96
    for (project, trial), group in stores.items():
        assert set(group) == set(ARMS)
        cold = pairs[project, trial, 'initial']
        attempts = list(cold_attempts('mindmem', cold['mindmem']))
        payer = ARMS[(data['projects'].index(project) + trial) % len(ARMS)]
        for arm, row in cold.items():
            assert list(cold_attempts(arm, row)) == attempts
            assert group[arm]['shared'] == (0 if arm == payer else 2 * len(attempts))

    totals = {}
    for arm in ARMS:
        assert len(usage[arm]) == len(data['results'][arm]) == 3
        trials = [trial_stats([stores[p, t][arm] for p in cases], usage[arm][t], data['results'][arm][t])
                  for t in range(3)]
        totals[arm] = trials
        print(arm, 'trials (first, within two, repeat first)', [(s['first'], s['passed'], s['repeat']) for s in trials])
        for phase in ('all', 'initial', 'repeat'):
            rows = [g[arm] for k, g in pairs.items() if phase in ('all', k[-1])]
            print(' ', phase, grade(rows), 'identical retries', retry_rate(rows))
            regressions = [r for r in rows if r['attempts'][0]['verdict'] == 'regression failed']
            print('    measured regression retries', len(regressions), 'recovered', sum(map(passed, regressions)))
            if phase == 'repeat':
                print('    first draft assessments', dict(Counter(
                    r['attempts'][0]['context'].get('decision', 'none') for r in rows)))
    print('Within-task identical retries / comparable pairs. Non-null effective edit hashes only.')
    print('A different edit may yield the same file or repeat the same mistake. Shared initial followed by repeats.', ARMS)
    for project in cases:
        cold = retry_rate([pairs[project, t, 'initial']['mindmem'] for t in range(3)])
        warm = [retry_rate([pairs[project, t, 'repeat'][a] for t in range(3)]) for a in ARMS]
        print(project, cold, *warm)
    print('No outages excludes gateway errors and timeouts. Clean also excludes length stops.')
    print('Whole paired stores excluded conservatively, including possible shared cold failures.')

    stable = {}
    for arm in ARMS[1:]:
        runs = list(zip(totals['mindmem'], totals[arm], strict=True))
        tests = [a['first'] > b['first'] and a['repeat'] > b['repeat'] and a['passed'] >= b['passed'] for a, b in runs]
        differences = [sum(a['projects'][i] - b['projects'][i] for a, b in runs) for i in range(len(cases))]
        sign = contrast(pairs, arm, first)
        wins, losses, ties = sign['projects']
        stable[arm] = all(tests) and wins > losses and sign['p'] < 0.025
        reported = dict(data['contrasts'][arm])
        # The TypeScript binomial recurrence rounds at 15 non-tied projects.
        assert math.isclose(reported.pop('p'), sign['p'], rel_tol=1e-14)
        assert reported == dict(wins=wins, losses=losses, ties=ties, differences=differences,
                                perRun=tests, stable=stable[arm])
        print('Against', arm, sign, 'per trial', tests, 'stable', stable[arm])
        for scope in ('all', 'no outages', 'clean'):
            matched(stores, arm, scope)
    assert data['stable'] == (stable['default'] and stable['coding'])
    print('Stable lead over both Mem0 arms', data['stable'])


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        raise SystemExit('Run audit.py [--sources | REPORT_DIRECTORY] without -O after score.ts --verify.')
    manifest = sources()
    if sys.argv[1:] != ['--sources']:
        folder = Path(sys.argv[1]) if sys.argv[1:] else HERE
        report, usage = read(folder / 'results.json'), read(folder / 'usage.json')
        audit(report, usage, manifest)
        assert (folder / 'sdk-status.json').is_file() or (folder / 'live').is_dir(), 'Missing SDK status records'
        sdk_calls(report, usage, folder)

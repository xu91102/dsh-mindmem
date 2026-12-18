"""Recount paired repair outcomes from the verified report, including failures and service disruptions."""
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'observed'))
from paired import ARMS, cold_attempts, contrast, first, passed


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def sdk_calls(data, usage, folder):
    """Replay the SDK request order. The ledger stores request status, not the inferred operation."""
    from usage import read as ledger
    public = folder / 'sdk-status.json'
    private = folder / 'live'
    if not public.is_file() and not private.is_dir():
        return
    recorded = read(public) if public.is_file() else {}
    exported = {}
    for arm in ('default', 'coding'):
        counts = Counter()
        for trial in range(3):
            totals = Counter()
            for entry in data['records']:
                if entry['arm'] != arm or entry['trial'] != trial:
                    continue
                name = f"{arm}-{entry['project']}-{trial}"
                if private.is_dir():
                    status = [c.get('unavailable') or ('truncated' if c.get('truncated') else 'ok')
                              for c in ledger(private / name / 'calls.sqlite')]
                else:
                    status = recorded[name]
                assert set(status) <= {'ok', 'gateway', 'timeout', 'truncated'}
                assert len(status) == entry['calls'] and status.count('truncated') == entry['truncated']
                exported[name] = status
                totals.update(status)
                index = 0
                for row in entry['rows']:
                    shared = row['phase'] == 'initial' and entry['shared']
                    steps = ([] if shared else ['read', 'draft'] * len(row['attempts'])) + ['write']
                    missing = 0
                    for step in steps:
                        result = status[index]
                        index += 1
                        if result in ('gateway', 'timeout'):
                            missing += 1
                            counts[step] += 1
                            if step == 'write' and row['phase'] != 'repeat':
                                counts['write before a later task'] += 1
                        if result == 'truncated':
                            counts[step + ' truncated'] += 1
                    assert missing == row['unavailable']
                assert index == len(status)
            assert all(totals[k] == usage[arm][trial][k] for k in ('gateway', 'timeout'))
        print(arm, 'request order, outages and truncations', dict(counts))
    if public.is_file():
        assert recorded == exported
    else:
        with public.open('x', encoding='utf-8') as out:
            json.dump(exported, out, sort_keys=True)
            out.write('\n')


def sources():
    def normalize(name):
        return re.sub('[-_.]+', '-', name).lower()

    paths = ('', 'patches', 'recovery', 'context', 'trust', 'path', 'calls', 'contrast', 'conditions',
             'observed', 'witness', 'local')
    old = {normalize(c['project']) for p in paths for c in read(HERE.parent / p / 'cases.json')['cases']}
    old.add('benedict')
    data = read(HERE / 'cases.json')
    cases = data['cases']
    new = {normalize(c['project']) for c in cases}
    assert len(old) == 283 and len(cases) == len(new) == 15 and old.isdisjoint(new)
    pins = {c['project'] + '@' + t['version'] for c in cases for t in c['targets']}
    assert len(pins) == 19 and all(len(c['targets']) in (1, 2) for c in cases)
    pins.update(c['project'] + '@' + c['fixed'] for c in cases)
    assert len(pins) == 34 and pins == set(data['archives'])
    print('Distinct package names', len(new), 'historical', len(old), 'source pins', len(pins))
    return {c['project']: c for c in cases}


def counts(rows):
    return (len(rows), sum(map(first, rows)), sum(map(passed, rows)))


def audit(data, usage, cases):
    assert data['model'] == 'workbuddy/hy4flash-free'
    assert list(cases) == data['projects'] and len(data['records']) == 180
    for name in ('cases.json', 'requirements.txt', 'protocol.md'):
        assert data['versions']['research/fidelity/repair/revision/' + name] == hashlib.sha256((HERE / name).read_bytes()).hexdigest()
    pairs = defaultdict(dict)
    stores = defaultdict(dict)
    interrupted, truncated = set(), set()
    for entry in data['records']:
        arm = entry['arm']
        unit = entry['project'], entry['trial']
        case = cases[entry['project']]
        assert arm not in stores[unit]
        stores[unit][arm] = entry
        expected = ['initial', 'backport', 'repeat'] if len(case['targets']) == 2 else ['initial', 'repeat']
        assert [r['phase'] for r in entry['rows']] == expected and unit[1] in range(3)
        if entry['truncated']:
            truncated.add(unit)
        for row in entry['rows']:
            key = (*unit, row['phase'])
            assert arm not in pairs[key] and case['id'] == row['id']
            pairs[key][arm] = row
            if row['unavailable']:
                interrupted.add(unit)
    assert len(pairs) == 102 and Counter(k[-1] for k in pairs) == dict(initial=45, repeat=45, backport=12)
    for (project, trial, phase), rows in pairs.items():
        assert set(rows) == set(ARMS) and len({r['input'] for r in rows.values()}) == 1
        if phase == 'initial':
            shared = list(cold_attempts('mindmem', rows['mindmem']))
            assert all(list(cold_attempts(a, r)) == shared for a, r in rows.items())
            assert rows['mindmem']['input'] == pairs[project, trial, 'repeat']['mindmem']['input']
    print('Project-trials with outages', len(interrupted), 'length stops', len(truncated), 'either', len(interrupted | truncated))
    totals = {}
    for arm in ARMS:
        trials = []
        for t, (stats, spent) in enumerate(zip(data['results'][arm], usage[arm], strict=True)):
            assert spent['requests'] == stats['requests'] and spent['stores'] == 15
            assert spent['gateway'] + spent['timeout'] == stats['unavailable']
            assert spent['input'] + spent['output'] == stats['tokens'] and stats['reasoning'] <= spent['output']
            trial = [(phase, rows[arm]) for (_, run, phase), rows in pairs.items() if run == t]
            n, f, p = counts([r for _, r in trial])
            repeated = sum(first(r) for phase, r in trial if phase == 'repeat')
            assert n == 34 and (f, p, repeated) == (stats['first'], stats['passed'], stats['repeat'])
            trials.append((f, p, repeated))
        assert len(trials) == 3
        totals[arm] = trials
        print(arm, 'trials (first, passed, repeat first)', trials)
        for scope in ('all', 'initial', 'repeat', 'backport', 'no outages', 'no outages or truncations'):
            selected = [r[arm] for (project, t, phase), r in pairs.items() if scope in ('all', phase)
                        or (scope == 'no outages' and (project, t) not in interrupted)
                        or (scope == 'no outages or truncations' and (project, t) not in interrupted | truncated)]
            print(' ', scope, counts(selected))
        warm = [r[arm] for k, r in pairs.items() if k[-1] != 'initial']
        reasons = Counter(r['attempts'][0]['verdict'] for r in warm if not first(r))
        print('  Warm failures and recoveries', {v: (n, sum(passed(r) for r in warm if r['attempts'][0]['verdict'] == v))
                                                  for v, n in reasons.items()})
        print('  Warm assessments', dict(Counter(r['attempts'][0]['context'].get('decision', 'none') for r in warm)))
    stable = True
    for arm in ARMS[1:]:
        tests = [f > a and p >= b and r > c for (f, p, r), (a, b, c) in zip(totals['mindmem'], totals[arm], strict=True)]
        sign = contrast(pairs, arm, first)
        wins, losses, _ = sign['projects']
        ok = all(tests) and wins > losses and sign['p'] < 0.025
        # Shared cold calls are charged only to the first arm. Without stage-level information a
        # third arm's first-row outage or store-wide truncation could also affect this comparison.
        complete, clean = set(), set()
        for unit, group in stores.items():
            (payer,) = [r for r in group.values() if r['shared'] == 0]
            compared = (group['mindmem'], group[arm])
            if payer['rows'][0]['unavailable'] or any(r['unavailable'] for d in compared for r in d['rows']):
                continue
            complete.add(unit)
            if not any(d['truncated'] for d in (*compared, payer)):
                clean.add(unit)
        for scope, units in [('no outages', complete), ('no outages or truncations', clean)]:
            chosen = [r for k, r in pairs.items() if k[:2] in units]
            print('  Matched', arm, scope, len({p for p, _ in units}), 'projects,', len(units), 'stores per arm',
                  counts([r['mindmem'] for r in chosen]), counts([r[arm] for r in chosen]))
        reported = data['contrasts'][arm]
        assert tests == reported['perRun'] and ok == reported['stable']
        assert sign['projects'] == [reported[k] for k in ('wins', 'losses', 'ties')] and sign['p'] == reported['p']
        if arm in ('default', 'coding'):
            stable &= ok
        both = [r for k, r in pairs.items() if k[-1] != 'initial' and not first(r[arm]) and not first(r['mindmem'])]
        print('Against', arm, sign, tests, 'warm both failed, recovered by MindMem, by control',
              len(both), sum(passed(r['mindmem']) for r in both), sum(passed(r[arm]) for r in both))
    assert stable == data['stable']
    print('Stable lead over both Mem0 arms', stable)


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        raise SystemExit('Run audit.py [--sources | REPORT_DIRECTORY] without -O after score.ts --verify.')
    cases = sources()
    if sys.argv[1:] != ['--sources']:
        folder = Path(sys.argv[1]) if sys.argv[1:] else HERE
        report, usage = read(folder / 'results.json'), read(folder / 'usage.json')
        audit(report, usage, cases)
        sdk_calls(report, usage, folder)

"""Reconstruct source eligibility and the two distinct decision rules from verified public reports."""
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
EARLIER = HERE.parent / 'observed'
sys.path.insert(0, str(EARLIER))
from paired import ARMS, contrast, first, passed

# The scheduled comparison retains both. PKG-INFO links lark-parser to lark and tabulate2 to tabulate.
RELATED = {'lark-parser', 'tabulate2'}


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def selector_digest(links, task, catalog):
    messages = [dict(role='system', content=links['selector']),
                dict(role='user', content=json.dumps(dict(issue=task, catalog=catalog), ensure_ascii=False))]
    body = dict(model=links['model'], stream=False, max_tokens=128, thinking={'type': 'disabled'},
                temperature=0, response_format={'type': 'json_object'}, messages=messages)
    return hashlib.sha256(json.dumps(body).encode()).hexdigest()


def sources():
    def normalize(name):
        return re.sub('[-_.]+', '-', name).lower()

    paths = ('', 'patches', 'recovery', 'context', 'trust', 'path', 'calls', 'contrast', 'conditions', 'observed')
    old = {normalize(c['project']) for p in paths for c in read(HERE.parent / p / 'cases.json')['cases']}
    old.add('benedict')  # import name of python-benedict
    cases = read(HERE / 'cases.json')['cases']
    names = {normalize(c['project']) for c in cases}
    assert len(old) == 207 and len(cases) == len(names) == 60 and names.isdisjoint(old)
    assert RELATED <= names
    links = read(HERE / 'links.json')
    assert set(links['projects']) == set(links['requests']) == {c['project'] for c in cases}
    catalog = [dict(id=i+1, issue=c['title']) for i, c in enumerate(read(EARLIER / 'cases.json')['cases'])]
    prior = read(EARLIER / 'results.json')
    assert links['model'] == prior['model'] and len(catalog) == 50
    outcomes = {(r['project'], r['trial']): [a['verdict'] == 'passed' for a in r['rows'][0]['attempts']
                if a['context']['review'] and a['verdict'] in ('passed', 'regression failed')]
                for r in prior['records'] if r['arm'] == 'mindmem'}
    menus = {}
    for task in cases:
        project = task['project']
        assert selector_digest(links, task['title'], catalog) == links['requests'][project]
        names = links['projects'][project]
        assert len(set(names)) == len(names) == 4
        for trial in range(3):
            menus[project, trial] = [v for name in names for v in outcomes[name, trial]]
    print('Selector requests', len(cases), 'outcomes', Counter(v for values in menus.values() for v in values),
          'menus by distinct outcomes', Counter(len(set(values)) for values in menus.values()))
    return menus


def audit(data, menus, transfer):
    pairs = defaultdict(dict)
    for record in data['records']:
        for row in [record] if transfer else record['rows']:
            unit = (record['project'], record['trial'])
            key = (*unit, row.get('phase', 'transfer'))
            arm = record['arm']
            assert unit in menus and arm not in pairs[key]
            pairs[key][arm] = row
    interim = data.get('interim')
    if interim:
        assert transfer and len(data['records']) == interim['completed'] < interim['planned']
        pairs = {k: v for k, v in pairs.items() if set(v) == set(ARMS)}
        assert len(pairs) * len(ARMS) == interim['paired']
        print('INCOMPLETE. Descriptive four-way pairs only.', len(pairs))
        complete = [v for v in pairs.values() if not any(r['interrupted'] for r in v.values())]
        for arm in ARMS:
            counts = [sum(metric(r[arm]) for r in complete) for metric in (first, passed)]
            stats = data['uninterrupted'][arm]['total']
            assert counts == [stats['first'], stats['passed']] and len(complete) == stats['jobs']
            print('Available', arm, len(complete), counts)
    else:
        assert len(pairs) == (180 if transfer else 471)
    for (project, trial, _), rows in pairs.items():
        assert set(rows) == set(ARMS) and len({(v['input'], v['id']) for v in rows.values()}) == 1
        if transfer and rows['mindmem']['transferStatus'] == 'contrast':
            assert len(set(menus[project, trial])) == 2
    if transfer:
        for n in range(3):
            print('Menus with', n, 'outcomes', Counter(r['mindmem']['transferStatus'] for (p, t, _), r in pairs.items()
                                                      if len(set(menus[p, t])) == n))
    for omit in (set(), RELATED):
        group = {k: r for k, r in pairs.items() if k[0] not in omit}
        print('Transfer' if transfer else 'Primary', 'excluding related packages' if omit else 'all', len(group))
        totals = {}
        for arm in ARMS:
            trials = []
            for trial in range(3):
                jobs = [(phase, r[arm]) for (_, t, phase), r in group.items() if t == trial]
                trials.append((sum(first(r) for _, r in jobs), sum(passed(r) for _, r in jobs),
                               sum(first(r) for phase, r in jobs if phase == 'repeat')))
            totals[arm] = trials
            print(arm, tuple(map(sum, zip(*trials))), trials)
        if interim:
            for trial in range(3):
                remaining = sum(t == trial and p not in omit for p, t in menus) - sum(k[1] == trial for k in group)
                assert remaining >= 0
                best = totals['mindmem'][trial][1] + remaining
                ahead = [arm for arm in ARMS[1:] if totals[arm][trial][1] > best]
                if ahead:
                    print('Trial', trial+1, 'remaining pairs', remaining, 'best possible within two', best, 'below', ahead)
            continue
        stable = True
        for arm in (ARMS[1:] if transfer else ARMS[2:]):
            checks = [x > a and y >= b and (transfer or z > c)
                      for (x, y, z), (a, b, c) in zip(totals['mindmem'], totals[arm])]
            test = contrast(group, arm, first)
            wins, losses, _ = test['projects']
            ok = all(checks) and wins > losses and test['p'] < (0.05/3 if transfer else 0.025)
            stable &= ok
            print(arm, checks, test, 'meets criteria', ok)
            if not omit and not transfer:
                assert checks == data['contrasts'][arm]['perRun'] and ok == data['contrasts'][arm]['stable']
        if not omit and not transfer:
            assert stable == data['stable']
        print('Meets all thresholds', stable)


if __name__ == '__main__':
    if not __debug__ or sys.argv[1:] not in ([], ['--sources']):
        raise SystemExit('Run audit.py [--sources] without -O after the public --verify checks.')
    group = sources()
    if len(sys.argv) == 1:
        audit(read(HERE / 'results.json'), group, False)
        final = HERE / 'transfer-results.json'
        audit(read(final if final.exists() else HERE / 'transfer-interim.json'), group, True)

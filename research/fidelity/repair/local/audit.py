"""Check publication metadata and retry coverage against the paired local study, without running models."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'observed'))
from paired import ARMS, verify


def read(file):
    return json.loads(file.read_text(encoding='utf-8'))


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def cohort():
    def names(rows):
        return {re.sub(r'[-_.]+', '-', c['project']).lower() for c in rows}

    past = ('', 'patches', 'recovery', 'context', 'trust', 'path', 'calls', 'contrast', 'conditions', 'observed', 'witness')
    previous = {'benedict'}
    for directory in past:
        previous.update(names(read(HERE.parent / directory / 'cases.json')['cases']))
    data = read(HERE / 'cases.json')
    cases = data['cases']
    assert len(cases) == len(names(cases)) == 16
    assert len(previous) == 267 and names(cases).isdisjoint(previous)
    selected = {c['project'] + '@' + ver for c in cases
                for ver in [c['fixed'], *(t['version'] for t in c['targets'])]}
    assert selected == data['archives'].keys() and len(selected) == 39
    return {c['project']: c for c in cases}


def audit():
    tasks = cohort()
    journal = read(HERE / 'journal.json')
    assert journal['patch'] == digest(HERE / 'before-journal.patch')
    report = read(HERE / 'results.json')
    assert report['model'] == 'Qwen3-4B-Instruct-2507-Q4_K_M'
    assert set(report['projects']) == tasks.keys()
    prefix = 'research/fidelity/repair/'
    assert journal['files'].keys() == {prefix + f for f in ('run.ts', 'score.ts')}
    for path, versions in journal['files'].items():
        assert report['versions'][path] == versions['initial']
        assert digest(HERE.parents[3] / path) == versions['updated']
    for file in ('protocol.md', 'requirements.txt', 'cases.json'):
        assert digest(HERE / file) == report['versions'][prefix + 'local/' + file]

    verify(str(HERE / 'results.json'))
    prior = set(journal['original'])
    done = set()
    retry = Counter()
    phases = Counter()
    for record in report['records']:
        name = '{arm}-{project}-{trial}'.format(**record)
        assert name not in done
        done.add(name)
        for row in record['rows']:
            phases[row['phase']] += 1
            again = row['observed'].get('retry')
            ctx = row['attempts'][-1]['context']
            if not again:
                assert 'retry' not in ctx
                continue
            assert record['arm'] == 'mindmem' and len(row['attempts']) == 2
            assert (name in prior) == ('retry' not in ctx)
            if name in prior:
                assert not again['delivered'] and 'decision' not in ctx
            elif again['delivered']:
                assert ctx['retry']['chars'] > 0
            retry.update(assessments=1, separate_input=int('retry' in ctx),
                         cases=int(bool(again['cases'])), hints=int(again['delivered']))
    assert len(prior) == 5 and prior < done and len(done) == 192
    assert phases == dict(initial=192, repeat=192, backport=84)
    usage = read(HERE / 'usage.json')
    for arm in ARMS:
        for trial, stats in enumerate(report['results'][arm]):
            costs = usage[arm][trial]
            assert costs['stores'] == 16 and stats['jobs'] == 39
            assert stats['requests'] == costs['requests']
            assert stats['tokens'] == costs['input'] + costs['output']
            assert stats['unavailable'] == costs['gateway'] + costs['timeout']
    print('Checked coverage', dict(phases), 'reassessments', dict(retry))


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Assertions required')
    audit()

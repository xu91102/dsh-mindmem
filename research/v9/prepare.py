"""Convert the pinned HotpotQA distractor validation split into private sentence histories."""
import hashlib
import json
import pathlib
import sys

import pyarrow.parquet as pq

source, dest = map(pathlib.Path, sys.argv[1:])
if hashlib.sha256(source.read_bytes()).hexdigest() != 'c20b638ca82b21d04fe12e14ff417ad05153d4d215a65de54497fca4e972f7c6':
    raise ValueError('Expected HotpotQA distractor validation parquet at 1908d6afbbead072334abe2965f91bd2709910ab')

with dest.open('x', encoding='utf-8') as out:
    for item in pq.read_table(source).to_pylist():
        docs = item['context']
        labels = item['supporting_facts']
        evidence = set(zip(labels['title'], labels['sent_id'], strict=True))
        if len({title for title, i in evidence}) < 2:
            continue
        rows = {}
        for title, sentences in zip(docs['title'], docs['sentences'], strict=True):
            for i, sentence in enumerate(sentences):
                if sentence.strip():
                    rows[title, i] = title + ': ' + sentence.strip()
        if not evidence.issubset(rows) or not 20 <= len(rows) <= 128 or len(rows) != len(set(rows.values())):
            continue
        entries = [{'quote': quote, 'date': ''} for quote in rows.values()]
        expected = [i for i, key in enumerate(rows) if key in evidence]
        out.write(json.dumps(dict(id=item['id'], entries=entries, question=item['question'],
                                  answer=item['answer'], expected=expected), ensure_ascii=False) + '\n')

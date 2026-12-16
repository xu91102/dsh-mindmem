"""Prepare pinned upstream sources outside the checkout. Requires Python 3.12+."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile

root = Path(sys.argv[1]).resolve()
here = Path(__file__).resolve().parent
if root.is_relative_to(here.parents[2]):
    raise ValueError("Use an external directory")
root.mkdir(mode=0o700, parents=True, exist_ok=True)
for item in json.loads((here / 'sources.json').read_text()):
    repo = item["repo"]
    archive = root / (repo.split("/")[1] + ".tar.gz")
    if not archive.exists():
        subprocess.run(["curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
                        f"https://codeload.github.com/{repo}/tar.gz/refs/tags/{item['tag']}",
                        "-o", str(archive)], check=True)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != item["sha256"]:
        raise ValueError(f"Hash mismatch for {repo}")
    folder = root / repo.split("/")[1]
    folder.mkdir(mode=0o700)
    with tarfile.open(archive) as tar:
        for entry in tar:
            if not entry.isfile():
                continue
            entry.name = entry.name.split('/', 1)[1]
            tar.extract(entry, folder, filter="data")
    print(repo, item["tag"])

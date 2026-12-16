"""Download and verify pinned release archives into an external scratch directory."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile

root = Path(sys.argv[1]).resolve()
if root.is_relative_to(Path(__file__).resolve().parents[3]):
    raise ValueError("Use a fresh directory outside the repository")
cohort = os.environ.get("MINDMEM_REPAIR_COHORT")
data = json.loads((Path(__file__).parent / (cohort if cohort in ("patches", "recovery", "context", "trust", "path") else ".") / "cases.json").read_text())
for name, package in data["archives"].items():
    project, version = name.split("@")
    dest = root / "upstream" / project / version
    archive = root / "archives" / project / (version + ".tar.gz")
    archive.parent.mkdir(exist_ok=True, parents=True)
    if not archive.exists():
        if not package["url"].startswith("https://files.pythonhosted.org/packages/"):
            raise ValueError("Expected a PyPI source distribution")
        subprocess.run(["curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
                        package["url"], "-o", str(archive)], check=True)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != package["sha256"]:
        raise ValueError("Hash mismatch for " + name)
    dest.mkdir(parents=True)
    with tarfile.open(archive) as tar:
        for member in tar:
            if not member.isfile():
                continue
            path = member.name.split("/", 1)[1]
            if path == "PKG-INFO":
                path = project + ".egg-info/PKG-INFO"
            if path.endswith((".py", "libraries.json", "PKG-INFO")):
                member.name = path
                tar.extract(member, dest, filter="data")
    print(name)

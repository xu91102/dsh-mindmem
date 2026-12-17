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
CALLS = cohort == "path" and os.environ.get("MINDMEM_CALL_STUDY") == "yes"
CONTRAST = CALLS and os.environ.get("MINDMEM_CONTRAST_STUDY") == "yes"
CONDITIONS = os.environ.get("MINDMEM_CONDITION_STUDY") == "yes"
OBSERVED = os.environ.get("MINDMEM_OBSERVED_STUDY") == "yes"
WITNESS = os.environ.get("MINDMEM_WITNESS_STUDY") == "yes"
LOCAL = os.environ.get("MINDMEM_LOCAL_REPAIR_STUDY") == "yes"
REVISION = os.environ.get("MINDMEM_REVISION_STUDY") == "yes"
RECONSIDER = os.environ.get("MINDMEM_RECONSIDER_STUDY") == "yes"
if RECONSIDER and not REVISION:
    raise ValueError("Reconsideration uses the revision protocol")
if REVISION and (not WITNESS or LOCAL or os.environ.get("MINDMEM_TRANSFER_INPUTS")):
    raise ValueError("Revision requires witness settings and independent tasks")
if LOCAL and not WITNESS:
    raise ValueError("Local repair uses witness settings")
if WITNESS and not OBSERVED:
    raise ValueError("The witness study requires the observed protocol")
if OBSERVED and not CONDITIONS:
    raise ValueError("The observed study requires the conditions protocol")
if CONDITIONS and not CONTRAST:
    raise ValueError("The conditions cohort requires the contrast study configuration")
data = json.loads((Path(__file__).parent / ("reconsider" if RECONSIDER else "revision" if REVISION else "local" if LOCAL else "witness" if WITNESS else "observed" if OBSERVED else "conditions" if CONDITIONS else "contrast" if CONTRAST else "calls" if CALLS else cohort if cohort in ("patches", "recovery", "context", "trust", "path") else ".") / "cases.json").read_text())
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
            resource = OBSERVED and project == "coolname" and path.startswith("src/coolname/data/") and path.endswith((".json", ".txt"))
            if resource or path.endswith((".py", "libraries.json", "PKG-INFO", "/data/imperatives.txt", "/data/imperatives_blacklist.txt")):
                member.name = path
                tar.extract(member, dest, filter="data")
    if OBSERVED:
        # Python reads all newlines as LF. Use that same source for the checker and both memory systems.
        for case in data["cases"]:
            if project != case["project"] or not any(t["version"] == version for t in case["targets"]):
                continue
            path = dest / case["path"]
            content = path.read_bytes()
            if b"\r\n" in content:
                path.write_bytes(content.replace(b"\r\n", b"\n"))
    print(name)

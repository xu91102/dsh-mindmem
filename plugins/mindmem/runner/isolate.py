"""Isolate an approved regression on a disposable source copy. Any runner error aborts verification."""
from pathlib import Path
import subprocess
import secrets
import signal
import tempfile
import json
import sys

PROFILE = """(version 1)
(deny default)
(allow file-read-metadata)
(allow file-read* (subpath "/usr/lib") (subpath "/System/Library") (subpath "/usr/share")
 (literal "/dev/urandom") (literal "/dev/random") (literal "/dev/null")
 (subpath (param "LIB")) (subpath (param "ENV")) (subpath (param "SRC")))
(allow sysctl-read)"""
BOOT = """import ctypes,resource,sys
lib=ctypes.CDLL('/usr/lib/libsandbox.dylib')
err=ctypes.c_char_p()
if lib.sandbox_init(sys.argv[1].encode(),0,ctypes.byref(err)):
    raise RuntimeError(err.value)
resource.setrlimit(resource.RLIMIT_CPU,(3,3))
resource.setrlimit(resource.RLIMIT_NOFILE,(64,64))
resource.setrlimit(resource.RLIMIT_FSIZE,(65536,65536))
sys.path[:0]=['./src','.']
print("ready",flush=True)
"""


class CpuLimitExceeded(RuntimeError):
    """The kernel reported exhaustion of the child CPU allowance."""


def isolated(src, script):
    profile = PROFILE
    for key, path in [('LIB', sys.base_prefix), ('ENV', sys.prefix), ('SRC', src)]:
        profile = profile.replace(f'(param "{key}")', json.dumps(str(Path(path).resolve())))
    # A printed "passed" followed by SystemExit is not a completed regression.
    marker = secrets.token_hex(24)
    command = [sys.executable, '-I', '-B', '-c', BOOT + script + "\nprint(" + repr(marker) + ")", profile]
    try:
        with tempfile.TemporaryFile() as output:
            proc = subprocess.run(command, cwd=src, env={'PATH': '/usr/bin:/bin', 'HOME': str(src)},
                                  stdin=subprocess.DEVNULL, stdout=output,
                                  stderr=subprocess.DEVNULL, timeout=6)
            output.seek(0)
            if proc.stdout is None:
                proc.stdout = output.read(65537)
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("Regression process timed out") from error
    if proc.returncode == -signal.SIGXCPU and proc.stdout.startswith(b'ready\n'):
        raise CpuLimitExceeded("Regression CPU limit exceeded")
    if proc.returncode not in (0, 1):
        raise RuntimeError(f"Abnormal regression process exit {proc.returncode}")
    if not proc.stdout.startswith(b'ready\n'):
        raise RuntimeError("Sandbox startup failed")
    if proc.returncode == 0:
        suffix = (marker + "\n").encode()
        if not proc.stdout.endswith(suffix):
            raise RuntimeError("Incomplete check")
        proc.stdout = proc.stdout[:-len(suffix)]
    return proc


def run(src, test):
    proc = isolated(src, test + '\nprint("passed")')
    return proc is not None and proc.returncode == 0 and proc.stdout.endswith(b'passed\n')


def observe(src, test, target, detailed=False, trace=False, edit=None, order=False, frames=False, nulls=False, operands=False):
    script = (Path(__file__).with_name("observe.py")).read_text()
    proc = isolated(src, script + "\nobserve" + repr((test, target, detailed, trace, edit, order, frames, nulls, operands)))
    if proc.returncode == 0 and proc.stdout.endswith(b"passed\n"):
        return None
    last = proc.stdout.splitlines()[-1]
    if proc.returncode != 1 or not last.startswith(b"observation "):
        raise RuntimeError("No complete observation from regression process")
    return json.loads(last[len(b"observation "):])


def checked_regression(base, test, file, edit=None):
    """Only two matching CPU signals on an edit establish this specific rejection."""
    try:
        observed = observe(base, test, file, True, True, edit, frames=True, nulls=True, operands=True)
    except CpuLimitExceeded:
        if edit is None:
            raise
        try:
            run(base, test)
        except CpuLimitExceeded:
            return {"exception": "CpuLimitExceeded"}
        raise RuntimeError("CPU limit reached only while tracing") from None
    if run(base, test) != (observed is None):
        raise RuntimeError("Observation changed the verdict")
    return observed


def mark_failure(fault, original_site=None):
    """Keep absolute assertion positions internal and return only the direction to the model."""
    site = fault.pop("assertionIndex", None)
    if site is None:
        return
    scope = fault["execution"].get("failure")
    if scope is None:
        scope = fault["assertion"] = {}
    if original_site is not None:
        scope["moved"] = "earlier" if site < original_site else "later" if site > original_site else "same"
    return site

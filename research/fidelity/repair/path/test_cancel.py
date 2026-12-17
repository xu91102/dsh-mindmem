"""Cancelling a host check also ends the sandbox and removes the source copy."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest


@unittest.skipUnless(sys.platform == "darwin" and sys.version_info[:2] == (3, 12), "Requires the local checker")
class CancelTest(unittest.TestCase):
    def test_cancel_during_regression(self):
        checker = Path(__file__).resolve().parents[4] / "plugins/mindmem/runner/check.py"
        request = dict(file="subject.py", content="def f(x):\n    return x\n", line=2,
                       test="from subject import f\nimport time\ntime.sleep(2)\nassert f(1) == 2")
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            with subprocess.Popen([sys.executable, "-IB", str(checker)], stdin=subprocess.PIPE,
                                  env={"PATH": "/usr/bin:/bin", "TMPDIR": str(home)}, text=True) as proc:
                json.dump(request, proc.stdin)
                proc.stdin.close()
                deadline = time.monotonic() + 4
                while time.monotonic() < deadline:
                    child = subprocess.run(["pgrep", "-P", str(proc.pid)], capture_output=True, text=True)
                    if child.stdout and list(home.rglob("subject.py")):
                        pid = int(child.stdout)
                        break
                    time.sleep(.01)
                else:
                    self.fail("no active sandbox with a disposable source copy")
                proc.terminate()
                self.assertNotEqual(proc.wait(timeout=2), 0)
                with self.assertRaises(ProcessLookupError):
                    os.kill(pid, 0)
                self.assertFalse(list(home.rglob("subject.py")))

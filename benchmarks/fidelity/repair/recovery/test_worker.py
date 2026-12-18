"""A failed process cannot attest that the patch failed a regression."""
import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("worker", Path(__file__).resolve().parents[1] / "worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


@patch.object(worker, "cohort", "recovery")
class WorkerTest(unittest.TestCase):
    def test_timeout_interrupts_collection(self):
        with patch.object(subprocess, "run", side_effect=subprocess.TimeoutExpired("python", 6)):
            with self.assertRaises(RuntimeError):
                worker.run(Path.cwd(), "")

    def test_signal_interrupts_collection(self):
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], -9, b"ready\n")):
            with self.assertRaises(RuntimeError):
                worker.run(Path.cwd(), "")

    def test_normal_regression_failure(self):
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 1, b"ready\n")):
            self.assertFalse(worker.run(Path.cwd(), ""))


if __name__ == "__main__":
    unittest.main()

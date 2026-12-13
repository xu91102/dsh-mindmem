"""Charge failure attempts and guard a single allowance across processes."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from budget import Ledger


class BudgetTest(unittest.TestCase):
    def test_embedding_and_answer_requests_share_the_same_limit(self):
        import asyncio
        import run_public

        async def ingest(name, item, client, user):
            await client.add([dict(role="user", content="event")], user, 1)

        async def answer(*args, **kw):
            await kw["mem0"].search("question", kw["user_id"])
            await kw["answerer"].generate("", "answer")

        with TemporaryDirectory() as tmp, patch.dict("os.environ", {
            "BENCH_MODEL": "fixture", "BENCH_BASE_URL": "http://localhost",
            "EMBED_BASE_URL": "http://localhost", "BENCH_API_KEY": "", "EMBED_API_KEY": "",
        }), patch.object(run_public, "ingest", ingest), patch.object(run_public.locomo, "process_question", answer), \
                patch.object(run_public.requests, "post") as post:
            post.return_value.status_code = 200
            post.return_value.json.return_value = dict(data=[dict(index=0, embedding=[1.0])])
            (Path(tmp) / "locomo.json").write_text('[{"qa":[{"category":1}]}]', encoding="utf-8")
            for limit in (0, 2):
                post.reset_mock()
                args = ["run_public", tmp, tmp, "locomo", "--retriever", "text-embedding-v4",
                        "--mode", "control", "--max-new-requests", str(limit)]
                with patch("sys.argv", args), self.assertRaisesRegex(RuntimeError, "budget"):
                    asyncio.run(run_public.main())
                self.assertEqual(post.call_count, limit)

    def test_cross_worker_limit_survives_restart(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "requests.db"
            Ledger(path, 7)

            def worker(i):
                try:
                    Ledger(path, 7).reserve("generate", str(i))
                    return True
                except RuntimeError:
                    return False

            with ThreadPoolExecutor(5) as pool:
                self.assertEqual(sum(pool.map(worker, range(20))), 7)
            self.assertFalse(worker(21))
            with self.assertRaises(ValueError):
                Ledger(path, 8)

    def test_aborted_request_stays_charged(self):
        with TemporaryDirectory() as tmp:
            db = Ledger(Path(tmp) / "requests.db", 2)
            db.reserve("select", "first")
            seq = db.reserve("generate", "second")
            db.finish(seq, 1050, 831, 27)
            with self.assertRaises(RuntimeError):
                db.reserve("generate", "third")

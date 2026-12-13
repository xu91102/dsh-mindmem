"""CPU tests for independently implemented MindMem optimization."""
import unittest
import torch
from protocol import valid
import train


class TrainingTest(unittest.TestCase):
    def test_causal_visibility_and_target_separation(self):
        data = train.fixture()
        sample = train.prepare(data)
        self.assertTrue(valid(sample, data["target"]))
        self.assertNotIn("target", sample["prompt"])
        self.assertNotIn("withheld", sample["prompt"])
        self.assertNotIn("withheld", str(sample["quotes"]))
        data["frame"]["candidates"][0]["key"] = "future"
        with self.assertRaises(ValueError):
            train.prepare(data)

    def test_clipped_surrogate_and_kl(self):
        zero = torch.zeros(1)
        high = torch.tensor([2.0]).log()
        self.assertAlmostEqual(train.loss(high, zero, high, 1., 0.2, 0.04).item(), -1.2, places=5)
        self.assertAlmostEqual(train.loss(high, zero, high, -1., 0.2, 0.04).item(), 2., places=5)
        self.assertGreater(train.loss(high, high, zero, 0., 0.2, 0.04).item(), 0)

    def test_real_causal_model_batching_and_generation(self):
        from transformers import GPT2Config, GPT2LMHeadModel
        import random

        class TinyTokenizer:
            eos_token_id = 2

            def apply_chat_template(self, messages, **kwargs):
                return "prompt"

            def encode(self, text, **kwargs):
                return [3, 4] if text == "prompt" else [5, 6]

            def decode(self, response, **kwargs):
                if response[0].item() % 2 == 0:
                    return '{"tau":"check","S":[1],"V":[]}'
                return "malformed"

        def reader(role, system, data, limit):
            return '{"score":4}' if role == "JUDGE" else "Pier 4"

        torch.manual_seed(7)
        torch.set_num_threads(1)
        model = GPT2LMHeadModel(GPT2Config(n_layer=1, n_embd=16, n_head=1, vocab_size=8, n_positions=24,
                                            bos_token_id=1, eos_token_id=2, pad_token_id=2))
        tokenizer, rng = TinyTokenizer(), random.Random(42)
        samples = [train.prepare(train.fixture())]
        initial = model.transformer.wte.weight.detach().clone()
        train.supervise(model, tokenizer, samples, "cpu", rng)
        sft = model.transformer.wte.weight.detach().clone()
        self.assertFalse(torch.equal(initial, sft))
        train.optimize(model, tokenizer, samples, "cpu", rng, max_tokens=3, clip=0.2, reader=reader)
        self.assertFalse(torch.equal(sft, model.transformer.wte.weight))

    def test_policy_updates_and_reference_freeze(self):
        result = train.smoke()
        self.assertGreater(result["sft_delta"], 0)
        self.assertGreater(result["grpo_delta"], 0)
        self.assertEqual(result["reference_delta"], 0)
        self.assertEqual(result["group"], 8)


if __name__ == "__main__":
    unittest.main()

"""Synthetic fixtures exercise only candidate consistency, not executable truth."""
import json
import tempfile
import unittest
from pathlib import Path

from axiom_candidate import FILES, candidate, digest


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.elf = b"\x7fELF synthetic fixture -- NOT executable"
        (self.root / "source-commit.txt").write_text("a" * 40 + "\n")
        (self.root / "cargo-lock.sha256").write_text("b" * 64 + "  Cargo.lock\n")
        (self.root / "toolchain.txt").write_text("synthetic tools\n")
        (self.root / "leveraged_prediction.so").write_bytes(self.elf)
        self.report = {
            "schema": "local-account-smoke-v1",
            "scope": "local account initialization only",
            "elf_sha256": digest(self.elf),
            "observations": [
                {"instruction": "initialize_user_positions", "bytes": 452,
                 "initialized": True, "repeat_preserved": True},
                {"instruction": "initialize_user_liquidity", "bytes": 348,
                 "initialized": True, "repeat_preserved": True},
            ],
        }
        self.refresh()

    def refresh(self):
        (self.root / "account-smoke.json").write_text(json.dumps(self.report))
        (self.root / "SHA256SUMS").write_text("".join(
            f"{digest((self.root / n).read_bytes())}  {n}\n" for n in FILES
        ))

    def test_consistent_is_still_unknown(self):
        result = candidate(self.root)
        self.assertEqual(result["verdict"], "UNKNOWN")
        self.assertFalse(result["independent_check"])
        self.assertFalse(result["execution_authorized"])
        self.assertIsNone(result["checker_identity"])

    def test_modified_bytes(self):
        (self.root / "leveraged_prediction.so").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            candidate(self.root)

    def test_wrong_elf_digest_even_with_new_manifest(self):
        self.report["elf_sha256"] = "c" * 64
        self.refresh()
        with self.assertRaises(ValueError):
            candidate(self.root)

    def test_scope_escalation(self):
        self.report["scope"] = "deployed settlement certified"
        self.refresh()
        with self.assertRaises(ValueError):
            candidate(self.root)

    def test_duplicate_observation(self):
        self.report["observations"][1] = self.report["observations"][0]
        self.refresh()
        with self.assertRaises(ValueError):
            candidate(self.root)

    def test_failed_observation(self):
        self.report["observations"][0]["repeat_preserved"] = False
        self.refresh()
        with self.assertRaises(ValueError):
            candidate(self.root)


if __name__ == "__main__":
    unittest.main()

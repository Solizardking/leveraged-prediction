"""Prepare an untrusted AXIOM TESTED candidate from a successful local smoke bundle."""
import argparse
import hashlib
import json
import re
from pathlib import Path

FILES = ("source-commit.txt", "cargo-lock.sha256", "toolchain.txt",
         "leveraged_prediction.so", "account-smoke.json")
EXPECTED = {"initialize_user_positions": 452, "initialize_user_liquidity": 348}
HEX = re.compile(r"[0-9a-f]{64}")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def candidate(root):
    blobs = {}
    for name in (*FILES, "SHA256SUMS"):
        path = root / name
        require(path.is_file() and not path.is_symlink(), f"Missing or invalid file: {name}")
        require(path.stat().st_size <= 32 * 1024 * 1024, f"Oversized file: {name}")
        blobs[name] = path.read_bytes()
    hashes = {name: digest(blobs[name]) for name in FILES}
    expected_manifest = "".join(f"{hashes[name]}  {name}\n" for name in FILES)
    require(blobs["SHA256SUMS"] == expected_manifest.encode(), "Manifest mismatch")
    commit = blobs["source-commit.txt"].decode().strip()
    require(re.fullmatch(r"[0-9a-f]{40}", commit), "Invalid source revision")
    lock = re.fullmatch(r"([0-9a-f]{64})  Cargo\.lock\n", blobs["cargo-lock.sha256"].decode())
    require(lock is not None, "Invalid lockfile digest")
    require(blobs["leveraged_prediction.so"].startswith(b"\x7fELF"), "Not an ELF")
    require(bool(blobs["toolchain.txt"].strip()), "Missing toolchain observations")
    report = json.loads(blobs["account-smoke.json"])
    require(report.get("schema") == "local-account-smoke-v1", "Unexpected report schema")
    require(report.get("scope") == "local account initialization only", "Unexpected claim scope")
    require(report.get("elf_sha256") == hashes["leveraged_prediction.so"], "ELF digest mismatch")
    observations = report.get("observations")
    require(isinstance(observations, list) and len(observations) == len(EXPECTED),
            "Missing or extra observations")
    seen = set()
    for item in observations:
        name = item.get("instruction")
        require(name in EXPECTED and name not in seen, "Unexpected or duplicate instruction")
        require(type(item.get("bytes")) is int and item["bytes"] == EXPECTED[name],
                "Account size mismatch")
        require(item.get("initialized") is True and item.get("repeat_preserved") is True,
                "Observation does not report success")
        seen.add(name)
    return {
        "schema": "leveraged-prediction-axiom-candidate-v1",
        "protocol_target": "axiom-verification-v1",
        "candidate_class": "TESTED",
        "verdict": "UNKNOWN",
        "scope": "local SBF account initialization only",
        "source_revision": commit,
        "reported_cargo_lock_sha256": lock.group(1),
        "files_sha256": hashes,
        "manifest_sha256": digest(blobs["SHA256SUMS"]),
        "checker_identity": None,
        "independent_check": False,
        "execution_authorized": False,
        "limitations": [
            "Self-reported bundle; no authenticated checker or independent replay.",
            "Source revision and lockfile association require independent verification.",
            "No settlement, model-to-binary correspondence or deployment claim."
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    args = parser.parse_args()
    print(json.dumps(candidate(args.bundle), sort_keys=True, indent=2))

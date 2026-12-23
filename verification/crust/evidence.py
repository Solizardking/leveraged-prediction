"""Make, or check, the evidence set for Lever's Lean models. The format and the checker are Crust's.

    python3 verification/crust/evidence.py check --crust ../Crust
    python3 verification/crust/evidence.py make  --crust ../Crust

`check` proves every theorem again and compares. It needs Lean 4.36.0 (on PATH, or in CRUST_LEAN), a checkout of
github.com/Solizardking/Crust, and no network, wallet or key. See REPORT.md for what the set does not cover.
"""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SET = Path(__file__).with_name("evidence-set.json")
MODELS = ("verification/Settlement.lean", "formal/LeverSettlement.lean", "verification/crust/LeverLedger.lean")


def theorems(path):
    """Every theorem a file states, with its namespace. The checker refuses a name that is not a theorem there."""
    space, names = "", []
    for line in (ROOT / path).read_text(encoding="utf-8").splitlines():
        if found := re.match(r"(namespace|end|theorem) (\w+)", line):
            word, name = found.groups()
            if word == "theorem":
                names.append(space + name)
            else:
                space = f"{name}." if word == "namespace" else ""
    return names


def main():
    ap = argparse.ArgumentParser(description="Make, or check, the evidence set for Lever's Lean models.")
    ap.add_argument("action", choices=("make", "check"))
    ap.add_argument("--crust", type=Path, required=True, help="a checkout of github.com/Solizardking/Crust")
    a = ap.parse_args()
    sys.path.insert(0, str(a.crust.resolve()))
    from verify import evidence_set as crust
    try:
        old = crust.load(SET.read_bytes()) if a.action == "check" else None
        new = {"schema": crust.SCHEMA, "subject": "Lever settlement: models only, nothing about the compiled program",
               "rows": [crust.model_row(path, theorems(path), ROOT) for path in MODELS]}
        raw = crust.canonical(new)
    except (OSError, ValueError, RuntimeError) as exc:
        print(f"no result: {exc}", file=sys.stderr)
        return 3
    print(crust.show(new))
    if a.action == "make":
        SET.write_bytes(raw)
    elif crust.canonical(old) != raw:
        print("\nDIFFERENT from evidence-set.json. A changed model, theorem, verdict or Lean version can cause this.")
        return 1
    else:
        print("\nDone again on this machine: the same")
    return 0 if all(o["verdict"] == "proved" for row in new["rows"] for o in row["obligations"]) else 1


if __name__ == "__main__":
    sys.exit(main())

"""Fail closed unless every expected theorem has an authorized axiom report."""
import pathlib
import re
import sys

EXPECTED = {
    "gross_bound",
    "loss_bound",
    "exclusive_profit_loss",
    "fee_bound",
    "protocol_fee_bound",
    "fee_partition",
    "accounting",
    "payout_bound",
    "profit_fee_floor",
    "protocol_fee_floor",
    "break_even",
    "opening_preserves_backing",
    "settlement_outflow_bound",
    "settlement_preserves_backing",
    "refund_preserves_backing",
    "deposit_preserves_backing",
    "withdrawal_preserves_backing",
    "oracle_freshness",
    "oracle_not_future",
    "oracle_confidence_bound",
    "settle_sample_in_window",
    "refund_excludes_settlement",
    "terminal_no_double_effect"
}
# Lean's standard foundational axioms; no custom or admitted axioms.
ALLOWED = {"propext", "Quot.sound", "Classical.choice"}
PREFIX = "LeveragedPrediction."


def check(log):
    seen = set()
    for line in log.splitlines():
        if not line.startswith("'" + PREFIX):
            continue
        match = re.fullmatch(
            r"'LeveragedPrediction\.([A-Za-z_]+)' (?:does not depend on any axioms|depends on axioms: \[([^\]]*)\])",
            line.strip(),
        )
        if match is None:
            raise ValueError(f"Unrecognized axiom report: {line}")
        name, axioms = match.groups()
        if name not in EXPECTED or name in seen:
            raise ValueError(f"Unexpected or duplicate theorem: {name}")
        dependencies = set(a.strip() for a in (axioms or "").split(",") if a.strip())
        if dependencies - ALLOWED:
            raise ValueError(f"{name}: unauthorized axioms {dependencies - ALLOWED}")
        seen.add(name)
    if seen != EXPECTED:
        raise ValueError(f"Missing theorem reports: {EXPECTED - seen}")
    print(f"{len(seen)} theorem axiom reports accepted")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: check_axioms.py LEAN_LOG")
    check(pathlib.Path(sys.argv[1]).read_text())

# Settlement mathematics — verification candidate

Status: independent integer model tested; native Rust parity and Lean kernel
checking pending. This is not a certificate for the deployed program.

## Domain and equations

Use integer collateral base units, positive signed-64-bit prices, and a
collateral range of 1,000,000 through 1,000,000,000 inclusive. Fixed rates are
1,000x leverage, 5x gross-profit cap, 10% profit fee, and 20% protocol share
of that fee. Let favorable mean exit >= entry for Up and exit <= entry for Down.

- M = floor(C * 1000 * abs(exit - entry) / entry)
- G = min(M, 5*C) when favorable, else zero.
- L = min(M, C) when unfavorable, else zero.
- F = floor(G / 10); Q = floor(F / 5); LP = F - Q.
- P = C - L + G - F.

The sign-magnitude formulation matches truncation toward zero, including
negative nonintegral results and zero-magnitude moves. Fees round down at
each stage. The unsigned magnitude is computed before applying the cap.
For valid inputs, the numerator is below 10^12 * 2^63 < 2^103, so it fits
the production i128 arithmetic. The payout is bounded by 6*C and all
returned fields fit u64 in this domain.

The target accounting identity is P + Q + LP + L = C + G. LP fees and losses
are accounting components; the identity alone does not establish physical
vault balances or successful token transfers.

## Reproduce

From the repository root:

```sh
python3 verification/check_model.py
cargo test -p leveraged-prediction --test settlement_spec --locked
(cd verification && lean Settlement.lean)
```

The Python suite passed 3 tests and 56,832 deterministic comparisons against
a separately written Python transcription of the Rust algorithm. It does not
execute the Rust program. The integration test invokes the production Rust
function across the same grid. The Lean candidate proves bounds and accounting
over arbitrary natural-number magnitude at fixed fees; proof acceptance must
be established using the pinned toolchain, not inferred from source inspection.

## Scope limits

- No formal correspondence between Rust signed division and the Lean model.
- No formal fixed-width overflow proof, LP solvency, oracle correctness,
  settlement lifecycle, or token transfer/ER execution refinement.
- No claim of an independently reviewed or deployed certified program.
- Treat proof errors or unauthorized axioms as verification failures.

## CI verification gate

The Settlement verification workflow runs three separate jobs: the Python
model, the pinned Lean 4.19.0 kernel check, and locked Cargo unit and integration
tests. The Rust toolchain is supplied by the Ubuntu runner and its version is
recorded; a fully pinned Rust environment remains future work. Lean warnings
are errors, and all twenty-three expected theorem axiom reports must be present and
contain only the standard Lean axioms (propext, Quot.sound, Classical.choice).
This is an arithmetic-model gate, not an executable or deployment certificate.

Review the workflow result for the exact PR head before merging. A missing,
queued, skipped, or failed check is not a successful verification.

## Abstract LP reserve model

Let A be pool assets including locked collateral, O aggregate open collateral,
and S a fixed safety reserve. The abstract backing predicate is A >= 6*O + S.
The six new theorem candidates establish preservation under an admitted open,
a bounded settlement, a refund, a deposit and a reserve-constrained withdrawal,
plus the settlement outflow bound. LP fees are retained in the pool; the user
payout and protocol fee are modeled as outflows. The opening assumption mirrors
the arithmetic condition in require_post_open_solvency, provided the supplied
balance represents A and the subsequent collateral credit is exact.

These are conditional mathematical statements, not claims about the deployed
state machine. Connecting them to the implementation requires independent
validation of actual token movements, aggregate collateral bookkeeping,
atomicity, withdrawal admission and safety-reserve recomputation. No on-chain
solvency guarantee is asserted. Kernel and axiom checks remain mandatory.

## Oracle and terminal lifecycle abstraction

The model assumes an identity check (owner, feed and exponent), full verification,
and a nonzero posted slot. It expresses freshness, nonfuture publication,
positive price, confidence bounds and settlement/refund window disjointness.
Time is modeled as nonnegative mathematical integers; checked i64 conversion,
serialization, cryptographic authentication and clock provenance require
separate executable correspondence. The terminal transition consumes the
abstract active flag once. This does not establish actual token-transfer
atomicity, scheduler liveness or replay safety of a deployed binary.

## Evidence and execution parity plan

Verification evidence must bind the exact source commit, Cargo.lock digest,
Lean version, theorem/axiom report, test report, compiled ELF digest, runtime
version, fixture digest and explicit claim scope. Missing evidence is unknown,
not a successful claim. The following are independent release gates:

| Gate | Required evidence |
| --- | --- |
| Native Rust | Locked unit and independent model parity test results |
| LiteSVM | Local fixture execution with account and balance comparisons, including failed transactions |
| MagicBlock | Isolated local validator and ER lifecycle, scheduler and custody observations |
| AXIOM | Authenticated evidence submission bound to source and artifact digests |
| HADES | Independent verification and authenticated readback of the same evidence digest |
| LEAN Trading | Read-only verification status keyed to an exact program build; no trade admission based on model-only proofs |

The integration plan does not assume that an external endpoint or identity is
configured. No live requests, signing, trading, deployment or custody operations
are authorized by a verification result.

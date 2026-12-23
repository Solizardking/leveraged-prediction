# Lever × Crust conformance report

Research only. This is not an audit and says nothing about any deployed program. No wallet, live market, RPC or deployment was used.

- **Lever source:** `5b8b184c098533f0736790e5407a690e687cabd3`
- **Crust checker:** `6ffbc23d3c6514e252601895eb850bfa5f950134` (the merge of Crust #224)

## Result

**The settlement arithmetic and the at-most-once rule are proved for hand-written models. Nothing yet shows that the compiled program follows those models when it moves money.** The only instructions run from the compiled program so far create two empty accounts.

| Property | Proved about a model | Seen in the Rust source, run natively | Seen in the compiled program |
| --- | --- | --- | --- |
| Accounting conservation | Yes, for any sequence of calls | One settlement at a time, 56,832 cases | Nothing |
| Bounded arithmetic | Yes, for the program's limits | Same 56,832 cases | Nothing |
| Solvency and reserve | Yes, for any sequence of calls | Unit tests of the check when a position opens | Nothing |
| At most one settlement or refund | Yes, for any sequence of calls | Position lookup only | Nothing. The test meant to show it cannot pass (finding 1) |
| At least one settlement or refund | **No** | Nothing | Nothing (finding 2) |
| Liquidity share pricing | **No** | Unit tests with a few values | Nothing |

## What was run again for this report

| Evidence | Result |
| --- | --- |
| `verification/Settlement.lean`, 23 theorems | Pass on the pinned Lean 4.19.0, and on 4.36.0 with Crust's checker |
| `formal/LeverSettlement.lean`, 7 theorems | Same. The repo's CI reports axioms for 4 of the 7 |
| `verification/check_model.py` | Pass, 56,832 cases. It compares two Python versions of the formula, not the Rust code |
| Rust unit tests and `settlement_spec.rs` | 49 and 2 pass. They run natively, not as compiled Solana bytes |
| `verification/run-sbf-evidence.sh` | Pass. Program SHA-256 `c25ee3bb287644ebff5600ba0d0b77c2fa8f3c5cf6957462780013a516e405de`, 699,144 bytes |
| Local MagicBlock test | **Not run.** It needs validators and two reviewed fixture programs. No CI workflow runs it |

The program hash was not compared with the one from CI, because that download was blocked here. So this does not show that the build is reproducible.

Crust's checker is stricter than the repo's CI. It replays every declaration through the Lean kernel and reads the axioms from the compiled file. CI reads them from text that the Lean file itself prints.

## What this adds

**A synthetic ledger**, [`LeverLedger.lean`](LeverLedger.lean). Until now the arithmetic and the retry rule were proved in two separate models, and the reserve was proved one step at a time. The ledger puts them together. For any sequence of opens, settlements, refunds, deposits and withdrawals, starting from an empty market:

- `value_is_conserved`: pool, fees and payments always add up to what came in.
- `open_positions_stay_backed`: the pool holds at least six times the open collateral.
- `a_payment_never_lacks_funds`: so the next settlement or refund can always be paid.
- `a_position_closes_at_most_once` and `a_retry_changes_nothing`.
- `a_settlement_pays_and_is_counted`: a settlement of an open position pays the exact amounts. This stops the at-most-once rule from being true only because nothing ever happens.

Two more theorems answer gaps listed in [the verification README](../README.md), still only on paper:

- `settlement_fits_the_machine`: within the program's limits, the largest intermediate fits `i128` and the payout and fees fit `u64`.
- `the_signed_form_agrees`: the signed division in `math.rs`, copied by hand, gives the same payout and protocol fee as the unsigned formula.

Five deliberate mistakes in the model were tried, such as not counting a closing or not crediting fees. Each one made a proof fail.

**A versioned evidence set**, [`evidence-set.json`](evidence-set.json), in Crust's `crust/evidence-set/draft-1` format. It has three `model` rows with 47 theorems, including helper lemmas.

**It has no `executable` row, on purpose.** Crust proves compiled bytes only for programs written in Crust, and Lever is an Anchor program. The format has no row for test results either, so the native and compiled observations are listed only in this report. They are not written down as proofs.

## Findings

1. **The local retry test cannot pass as written.** In `tests/local-full-flow.test.ts`, `readBalances` (line 481) reads three accounts, but its callers unpack four values. The escrow balance is therefore always `undefined`. The direct escrow checks (lines 555 and 627) compare `undefined` with `undefined` and always pass. The check inside the retry window (line 643) compares three items with four and always fails. Both behaviours were confirmed on the repo's vitest 4.1.11 with a small copy of the code, not with the full test. Adding `payoutEscrow` to the list on line 482 should fix it. Until it then passes, there is no runtime evidence for retries.

2. **At most once is proved. At least once is not.** Only `settle_position` closes a position, and only the scheduler can sign for it. The task runs 25 times, one second apart, and refunds start 20 seconds after opening. That leaves about five tries for a refund. If they all fail, this source has no other way to close the position. The user's collateral stays in the pool, and liquidity providers can't deposit or withdraw, because both need a market with no open positions. This was read from the source and not reproduced.

3. **One theorem assumes something the program does not check.** `withdrawal_preserves_backing` assumes that a safety reserve stays behind after a withdrawal. `execute_withdrawal` does not check that. It requires no open positions, and a close-only market can be emptied. No loss follows from this, because nothing is owed at that point. The ledger models the real rule.

4. **The solvency check never decides anything today.** With at most eight positions of at most 1,000 USDC, and a pool of at least 100,000 USDC at every open, the check always passes (`the_caps_already_imply_the_solvency_check`). It is still a good safeguard. A test of the full `open_position` instruction can't make it fail without changing those limits.

5. **Some oracle theorems restate their own assumptions.** For example, `oracle_not_future` assumes that the price is not from the future and concludes the same. They describe the rules well, but they are not evidence that the program applies them.

6. **Two documents are out of date.** `verification/README.md` says the Lean and Rust checks are pending, and `verification/LITESVM.md` says its test was never run. Both now pass in CI.

## Trust boundaries

No proof here covers any of these. Each needs its own evidence.

| Boundary | What is assumed |
| --- | --- |
| **Oracle** | The price is honest, and the feed account and verification level mean what they say. The program settles on the first valid price a scheduler run sees in a 10-second window, so timing matters too |
| **Custody** | The token program moves exact amounts, and a failed transaction undoes everything. The payout goes to the token account chosen when the position opened. Settlement checks its mint and that it is usable, not who owns it. Escrow claims are not modelled |
| **Delegated runtime** | The rollup runs the same bytes, runs calls one at a time, and commits its state back to Solana |
| **Scheduler** | It runs on time, runs often enough, and is the only holder of its signer |
| **Model** | The ledger matches the Rust code. A person has to judge that |

The ledger is more permissive than the program. It has no size limits, position caps, share accounting or close-only mode, so its results don't depend on those checks. It does rely on the solvency check when a position opens, and on withdrawals needing no open positions.

## Next steps

1. Fix finding 1, then run the local MagicBlock test and keep its output.
2. Run `settle_position` from the compiled program in LiteSVM with made-up accounts, and compare every balance with the ledger. Cover a win, a loss with no payout, a refund, a repeat after each, the escrow path and a failed transfer. This would be the first evidence about how the compiled program moves money. LiteSVM can skip signature checks, so it needs no scheduler key. It would not test the real scheduler.
3. Decide what should happen to a position when the scheduler never settles it.
4. Model share pricing for deposits and withdrawals, including rounding.
5. Ask for an `observed` row in Crust's format, so that test results get a place that can't be confused with a proof.

## Check it again

You need Python 3.10 or later, Lean 4.36.0 and a Crust checkout at the commit above.

```sh
CRUST_LEAN=/path/to/lean python3 verification/crust/evidence.py check --crust /path/to/Crust
```

It proves all 47 theorems again and compares the result with the file. It exits with 0 when they match, 1 when something differs or is not proved, and 3 when it could not finish. CI does not run it yet.

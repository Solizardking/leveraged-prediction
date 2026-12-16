# Lever settlement retry model

Run `lean formal/LeverSettlement.lean` with Lean 4.19.0, or see the Lever settlement model CI workflow. The model proves that arbitrary finite retry traces for one existing position commit at most one payout or refund **credit**. Direct transfer and escrow are alternative destinations, not two credits.

## Rust anchors at 254faadf764e656a836a0a405031fb109c76a4c8

- [Position identity and salt](../programs/leveraged-prediction/src/instructions/settle_position.rs): the handler looks up market ID and nonce within the user's canonical positions PDA. A missing position returns success with no transfer; a wrong salt aborts. Early calls and ineligible oracle samples are modeled as no-ops. Pricing and oracle eligibility themselves are out of scope.
- [Opening and scheduling](../programs/leveraged-prediction/src/instructions/open_position.rs): the market checks and increments its nonce with checked arithmetic. The bound assumes the same logical position is never reopened and attempts see serialized, committed state.
- [Terminal state](../programs/leveraged-prediction/src/instructions/settle_position.rs): one nonzero payout can go to the selected destination **or** fallback escrow. The handler then removes the position, including when the payout is zero. The model assumes atomic rollback of token CPIs and state on transaction failure, including a failure after transfer. It does not prove those runtime semantics or deployment correspondence.
- [Fallback claim](../programs/leveraged-prediction/src/instructions/claim_fallback_payout.rs) sweeps an aggregate escrow balance; it is not another withdrawal from the market for the original position. Escrow custody, aliasing and claim correctness are not proved here. The separately transferred protocol fee is not a user payout.

## Evidence boundary

The Rust test `retry_and_noop_paths_have_no_domain_event_emission` checks source shape, not re-execution or token balances. `positions_with_the_same_nonce_are_isolated_by_market` checks lookup isolation, and the scheduling test checks account order and flags. They support the mapping but do not prove it.

Next runtime regression: in an isolated local fixture, run early/no-oracle calls, one valid settlement, retry the exact instruction across the refund boundary, and compare market and user/escrow balances and counters. Add refund-first, zero payout, rollback after transfer, and fallback cases. No executable refinement, real-funds test, or production readiness is claimed.

## Contribution from lean-solana-client

Use [lean-solana-client's verification action](https://github.com/Solizardking/lean-solana-client/blob/master/docs/GITHUB-ACTION.md) as a candidate shared kernel checker once its release commit and toolchain are reviewed. Keep the separate theorem-by-theorem axiom gate above. Its native fixture writer provides a template for independently encoding unsigned messages: a useful first contribution is matching the full scheduled settle instruction (discriminator, nonce, task salt, account order, writable/signer bits) against Anchor-generated fixtures. That would test encoding, not payout execution; retain the stateful Rust/ER regression as a separate gate.

The client's [read-only ELF attestation](https://github.com/Solizardking/lean-solana-client/tree/master/attest) can compare finalized base-layer program bytes to a pinned build, assuming a trusted RPC. It does not establish that an ER has loaded those same bytes. The x86-64 backend is an off-chain tool and not the lean-svm sBPF compiler. No SDK dependency, upstream PR, deployment or wallet access is needed for this model.

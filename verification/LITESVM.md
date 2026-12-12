# LiteSVM executable smoke test

This is the first executable test gate, separate from native Rust arithmetic
parity and Lean theorem acceptance. It uses the Python LiteSVM wrapper from
solders 0.29.0 and an explicitly supplied local build. No RPC is used.

## Reproduce

From a clean checkout with the project's Anchor 1.0.2/SBF toolchain:

```sh
anchor build --ignore-keys
python3 -m venv .venv-litesvm
. .venv-litesvm/bin/activate
python -m pip install 'solders==0.29.0'
python verification/litesvm_account_smoke.py --elf target/deploy/leveraged_prediction.so
```

Do not use Python optimization flags that disable assertions.

The test creates two empty user accounts in an isolated VM, compares ownership,
serialized size, discriminator, zero-initialized state and rent backing, and
checks that repeated initialization preserves data and account lamports.
The report includes the input ELF SHA-256. Record the clean source commit,
Cargo.lock digest, Anchor/SBF toolchain versions and solders version separately
when collecting evidence; a digest by itself does not establish build provenance.

The harness is currently unexecuted: the authoring environment lacks Anchor,
a compiled ELF, and solders. Successful execution is required before claiming
even account initialization parity. No claims about token settlement, LP
solvency, oracle authentication, MagicBlock delegation/scheduling or live
program identity follow from this test. Dependency transitive locking and
a reproducible SBF build runner are future work.

## Automated build evidence

The SBF executable evidence workflow requests cargo-build-sbf 4.2.0,
platform tools v1.57, SBPF v0 and solders 0.29.0. It invokes the SBF builder
directly with Cargo --locked, without IDL generation, and rejects tracked
source changes. These initial compatibility pins require successful CI
validation before they can be treated as a supported toolchain.

A successful run uploads the ELF, source commit, Cargo.lock digest,
recorded toolchain versions, account-smoke JSON and SHA256SUMS. Keypair files
are not included. A PR checkout can be a synthetic merge commit; use the
recorded source-commit.txt rather than assuming it identifies the PR head.
The evidence establishes only local account initialization observations, not
bit-for-bit reproducibility, signed provenance or deployed program identity.

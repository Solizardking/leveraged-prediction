#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
: "${EVIDENCE_DIR:?Set EVIDENCE_DIR to a new directory outside the checkout}"
[[ ! -e "$EVIDENCE_DIR" ]] || { echo "Evidence directory already exists" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Clean checkout required" >&2; exit 1; }
mkdir -p "$EVIDENCE_DIR"
EVIDENCE_DIR="$(cd "$EVIDENCE_DIR" && pwd)"
build_dir="$(mktemp -d)"
trap 'rm -rf -- "$build_dir"' EXIT
git rev-parse HEAD > "$EVIDENCE_DIR/source-commit.txt"
sha256sum Cargo.lock > "$EVIDENCE_DIR/cargo-lock.sha256"
{
  rustc --version
  cargo --version
  cargo build-sbf --version
  python --version
  python -m pip freeze
} > "$EVIDENCE_DIR/toolchain.txt"
python -c 'from importlib.metadata import version; assert version("solders") == "0.29.0"'
NO_DNA=1 cargo build-sbf \
  --manifest-path programs/leveraged-prediction/Cargo.toml \
  --sbf-out-dir "$build_dir" --arch v0 --tools-version v1.57 -- --locked
git diff --exit-code HEAD --
elf="$build_dir/leveraged_prediction.so"
test -s "$elf"
cp "$elf" "$EVIDENCE_DIR/leveraged_prediction.so"
python verification/litesvm_account_smoke.py --elf "$EVIDENCE_DIR/leveraged_prediction.so" > "$EVIDENCE_DIR/account-smoke.json"
# Not part of the bundle: its manifest and claim scope cover account setup only.
python verification/litesvm_rescue_position.py --elf "$EVIDENCE_DIR/leveraged_prediction.so"
(
  cd "$EVIDENCE_DIR"
  sha256sum source-commit.txt cargo-lock.sha256 toolchain.txt leveraged_prediction.so account-smoke.json > SHA256SUMS
  sha256sum --check SHA256SUMS
)

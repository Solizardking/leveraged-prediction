#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/bin"
# These are inert bytes, not actual executable fixtures. No validator is started.
printf 'synthetic oracle\n' > "$tmp/oracle.so"
printf 'synthetic session\n' > "$tmp/session.so"
oracle_hash="$(sha256sum "$tmp/oracle.so" | cut -d ' ' -f 1)"
session_hash="$(sha256sum "$tmp/session.so" | cut -d ' ' -f 1)"
bad_hash="$(printf '%064d' 0)"
for name in anchor solana mb-stack curl pnpm node; do
  cat > "$tmp/bin/$name" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "${0##*/}" >> "$MOCK_CALLS"
exit 72
MOCK
  chmod +x "$tmp/bin/$name"
done
export PATH="$tmp/bin:$PATH"
export MOCK_CALLS="$tmp/calls"
run_case() {
  local expected="$1" diagnostic="$2" expected_calls="$3"
  shift 3
  : > "$MOCK_CALLS"
  local status=0
  env -u DATABASE_URL -u LOCAL_STACK_PID_FILE KEEP_LOCAL_SERVICES=0 \
    LOCAL_E2E_PINNED=1 LOCAL_ORACLE_FIXTURE="$tmp/oracle.so" \
    LOCAL_SESSION_KEYS_FIXTURE="$tmp/session.so" \
    LOCAL_ORACLE_SHA256="$oracle_hash" LOCAL_SESSION_KEYS_SHA256="$session_hash" \
    "$@" bash "$root/scripts/run-local-e2e.sh" > "$tmp/output" 2>&1 || status=$?
  if [[ "$status" != "$expected" || "$(cat "$MOCK_CALLS")" != "$expected_calls" ]]; then
    cat "$tmp/output" >&2
    echo "Unexpected exit or mocked command invocation: $status" >&2
    exit 1
  fi
  if [[ -n "$diagnostic" ]]; then
    grep -Fq "$diagnostic" "$tmp/output"
  fi
}
run_case 1 "Missing or unreadable local oracle fixture" "" LOCAL_ORACLE_FIXTURE="$tmp/missing"
run_case 1 "Pinned mode requires LOCAL_SESSION_KEYS_FIXTURE" "" LOCAL_SESSION_KEYS_FIXTURE=""
run_case 1 "Pinned mode requires both lowercase SHA-256 digests" "" LOCAL_ORACLE_SHA256=""
run_case 1 "Pinned mode requires both lowercase SHA-256 digests" "" LOCAL_SESSION_KEYS_SHA256=invalid
run_case 1 "Oracle fixture digest mismatch" "" LOCAL_ORACLE_SHA256="$bad_hash"
run_case 1 "Session keys fixture digest mismatch" "" LOCAL_SESSION_KEYS_SHA256="$bad_hash"
run_case 1 "Set LOCAL_E2E_PINNED=1" "" LOCAL_E2E_PINNED=0
# Valid pins reach the mocked build, which deliberately fails before execution.
run_case 72 "" anchor
echo "Pinned fixture preflight regression checks passed (8 cases)."

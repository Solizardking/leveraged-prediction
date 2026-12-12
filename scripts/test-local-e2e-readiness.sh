#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/local-e2e-readiness.sh"

# Mock the transport: no validator, wallets, network, or package installation.
MOCK_RESPONSE=''
MOCK_STATUS=0
curl() {
  printf '%s' "$MOCK_RESPONSE"
  return "$MOCK_STATUS"
}
expect_health() {
  local expected="$1" actual
  MOCK_RESPONSE="$2"
  MOCK_STATUS="${3:-0}"
  if rpc_health_ok http://127.0.0.1:8899; then
    actual=0
  else
    actual=1
  fi
  if [[ "$actual" != "$expected" ]]; then
    printf 'Unexpected health classification: %s\n' "$MOCK_RESPONSE" >&2
    exit 1
  fi
}
expect_health 0 '{"jsonrpc":"2.0","id":1,"result":"ok"}'
expect_health 1 '{"jsonrpc":"2.0","id":1,"error":{"code":-32005,"message":"Node unhealthy"}}'
expect_health 1 '{"jsonrpc":"2.0","id":1,"result":"unhealthy"}'
expect_health 1 '{"jsonrpc":"2.0","id":2,"result":"ok"}'
expect_health 1 '{"id":1,"result":"ok"}'
expect_health 1 '{"jsonrpc":"2.0","id":1,"result":"ok","error":null}'
expect_health 1 '<html>OK</html>'
expect_health 1 ''
expect_health 1 'null'
expect_health 1 '{"jsonrpc":"2.0","id":1,"result":"ok"}' 28

log="$(mktemp)"
trap 'rm -f -- "$log"' EXIT
MOCK_RESPONSE='{"jsonrpc":"2.0","id":1,"result":"ok"}'
MOCK_STATUS=0
wait_for_local_rpc http://127.0.0.1:8899 base "$$" "$log" 1
wait_for_local_rpc http://127.0.0.1:7799 ER "$$" "$log" 1

MOCK_RESPONSE='{"jsonrpc":"2.0","id":1,"result":"unhealthy"}'
for label in base ER; do
  if wait_for_local_rpc http://127.0.0.1:8899 "$label" "$$" "$log" 1 2>/dev/null; then
    echo "Expected $label readiness failure" >&2
    exit 1
  fi
done

# A healthy response cannot hide an already exited stack process.
MOCK_RESPONSE='{"jsonrpc":"2.0","id":1,"result":"ok"}'
(sleep 0.01) &
dead_pid=$!
wait "$dead_pid"
if wait_for_local_rpc http://127.0.0.1:8899 base "$dead_pid" "$log" 1 2>/dev/null; then
  echo "Expected exited-stack readiness failure" >&2
  exit 1
fi
echo 'Local RPC readiness regression checks passed (15 cases).'

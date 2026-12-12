#!/usr/bin/env bash
# Sourced by the local E2E runner and its dependency-light regression test.

rpc_health_ok() {
  local payload
  payload="$(curl -fs --connect-timeout 1 --max-time 2 -X POST "$1" \
    -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' 2>/dev/null)" || return 1

  printf '%s' "$payload" | node -e '
    try {
      const value = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
      process.exitCode = value !== null &&
        value.jsonrpc === "2.0" && value.id === 1 &&
        value.result === "ok" &&
        !Object.prototype.hasOwnProperty.call(value, "error") ? 0 : 1;
    } catch {
      process.exitCode = 1;
    }
  '
}

wait_for_local_rpc() {
  local endpoint="$1" label="$2" stack_pid="$3" stack_log="$4"
  local attempts="${5:-60}" attempt
  for ((attempt = 1; attempt <= attempts; attempt++)); do
    if ! kill -0 "$stack_pid" 2>/dev/null; then
      break
    fi
    if rpc_health_ok "$endpoint" && kill -0 "$stack_pid" 2>/dev/null; then
      return 0
    fi
    if ((attempt < attempts)); then
      sleep 0.5
    fi
  done
  printf '%s RPC did not become healthy: %s\n' "$label" "$endpoint" >&2
  if [[ -f "$stack_log" ]]; then
    cat "$stack_log" >&2
  fi
  return 1
}

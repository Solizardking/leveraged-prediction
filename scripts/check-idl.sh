#!/bin/sh
set -eu

idl=${1:-target/idl/leveraged_prediction.json}
expected=3e1b7b95b8ab76eb500a6dfd32856f4a9fcb2bc7f719edb0f29439b2c761798e
actual=$(
  LC_ALL=C LANG=C jq -cS '{instructions,accounts,events,types,errors}' "$idl" |
    LC_ALL=C LANG=C shasum -a 256 |
    awk '{print $1}'
)

if [ "$actual" != "$expected" ]; then
  printf 'IDL contract mismatch: expected %s, got %s\n' "$expected" "$actual" >&2
  exit 1
fi

printf 'IDL contract verified: %s\n' "$actual"

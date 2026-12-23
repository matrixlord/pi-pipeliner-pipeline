#!/bin/bash

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOKS="$HOME/.pi/agent/extensions/pipeliner/tests/mocks/hooks.mjs"
FAILED=0

for test_file in "$DIR"/tests/*.test.ts; do
  node --experimental-loader "$HOOKS" "$test_file" 2>/dev/null
  if [ "${PIPESTATUS[0]}" -ne 0 ]; then FAILED=1; fi
done

exit $FAILED

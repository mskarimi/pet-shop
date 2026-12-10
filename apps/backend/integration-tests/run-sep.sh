#!/bin/sh
# Boot Medusa once per Jest process so module-loader state cannot cross suites.
result=0
for suite in integration-tests/http/sep-*.spec.ts; do
  pnpm test:integration:http -- "$suite" || result=1
done
exit "$result"

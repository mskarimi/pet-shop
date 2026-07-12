# Testing strategy

## Existing commands

- Storefront lint: `pnpm --filter @petshop/storefront lint`
- Storefront build: `pnpm --filter @petshop/storefront build`
- Backend build: `pnpm --filter @petshop/backend build`
- Backend unit: `pnpm --filter @petshop/backend test:unit`
- Backend module integration: `pnpm --filter @petshop/backend test:integration:modules`
- Backend HTTP integration: `pnpm --filter @petshop/backend test:integration:http`
- Repository build/lint/test orchestration: `pnpm build`, `pnpm lint`, `pnpm test`
- Diff whitespace: `git diff --check`

There is no dedicated typecheck script in the root, storefront, backend, or CMS; no storefront test script; and no backend lint script. `next.config.js` sets `typescript.ignoreBuildErrors: true`; a successful storefront build does not prove type correctness. Root Turbo lint/test can fail because not every workspace defines the corresponding task.

## Existing coverage

The only discovered test file is `apps/backend/src/modules/otp-auth/__tests__/phone.unit.spec.ts`, covering Iranian mobile normalization. No HTTP integration specs were found under `integration-tests/http`, and no non-unit module specs were found.

## Expected validation by change

Run the closest app lint/build and any relevant test script. For financial flows, add or manually verify success, duplicate callback/retry, mismatch, insufficient balance, partial failure, and terminal-state cases. For UI changes, verify Persian copy, RTL layout, mobile fixed actions, loading/error/empty states, and query invalidation.

Critical missing automated coverage: checkout preparation, Jibimo callback/completion/capture idempotency, wallet debit and paid status, top-up credit idempotency/failure, cancellation credit-before-cancel failure recovery, fulfillment cancellation guards, money conversion, server/client boundaries, and React Query invalidations.

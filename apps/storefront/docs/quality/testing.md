# Testing and validation

No storefront test file, test configuration, setup utility, fixture/mock directory, coverage script, test dependency, or `test` script was found. There is therefore no verified unit/component/hook/integration/E2E naming or placement convention, React Query wrapper, or router/i18n test wrapper.

Exact available checks:

```sh
pnpm --filter @petshop/storefront lint
pnpm --filter @petshop/storefront build
pnpm --filter @petshop/storefront analyze
git diff --check
```

`analyze` is a build command, not a routine correctness check. There is no typecheck command. `next.config.js` sets `typescript.ignoreBuildErrors: true`, so build does not prove type safety. Root `pnpm lint`/`pnpm test` orchestrate Turbo tasks but can fail where workspaces lack scripts; use the storefront commands above.

## Recommended future matrix (`Missing coverage`)

| Area | Minimum behavior |
| --- | --- |
| Query hook | key/options, enabled condition, loading/error/success, pagination |
| Mutation hook | payload, pending/error, every invalidated/updated cache |
| Form/dialog | localized validation, defaults, reset/open/close, keyboard/focus, repeat submit |
| Responsive component | narrow/wide layout, long Persian copy, fixed-nav clearance |
| Authenticated page | authenticated/anonymous/redirect and safe callback |
| Commerce flow | success/failure/cancel/retry/idempotency and cross-domain invalidation |
| Money formatting | Rial-to-Toman, Toman-to-Rial boundary, null/zero/invalid/large values |

Critical missing coverage includes cart lifecycle, checkout preparation/completion, payment results, wallet checkout/top-up, cancellation, orders, server/client boundaries, query invalidation, i18n/RTL, and accessibility. Until tooling is explicitly added, report focused manual verification; do not invent a test command.

`Homepage blog`: no test runner is installed. `node --experimental-strip-types scripts/test-homepage-articles.mts` is a dependency-free merge harness for overlap, stable order, backfill, target limit, title collisions, empty sources, and input immutability. Add runner coverage for mapped identifier fallback, detail-session tracking, no listing increments, CMS draft rejection, and `/blog` versus `/blogger` activation.

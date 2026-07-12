# Backend testing and quality

**Canonical** for backend-specific validation commands and coverage expectations. The [repository testing strategy](../../../../docs/testing-strategy.md) remains canonical for cross-application test orchestration.

Available backend suites are:

```sh
pnpm --filter @petshop/backend test:unit
pnpm --filter @petshop/backend test:integration:modules
pnpm --filter @petshop/backend test:integration:http
pnpm --filter @petshop/backend build
```

Run the narrowest relevant suite, then `git diff --check`. There is no backend lint or standalone typecheck script. A script's existence does not prove that a behavior has coverage.

For a new module or flow, add coverage in proportion to risk: utilities and validation; service/model constraints and idempotency; HTTP validation, authentication, authorization, ownership, statuses, and response shapes; workflow ordering, compensation, retries, and partial failure; fresh/upgrade migrations; repeatable seeds; and OpenAPI contract accuracy.

**Needs verification:** current coverage remains limited in several module, workflow, migration, authorization, seed, and OpenAPI areas described in the [module guide](../modules/overview.md). Report missing coverage rather than claiming the available commands validate it.

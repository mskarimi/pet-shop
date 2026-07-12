# Backend task workflow and definition of done

Use the [repository task workflow](../../../../docs/task-workflow.md) for cross-application tracing. For backend work, also read the nearest `AGENTS.md`, inspect the route/middleware, workflow, module service/model, caller, and generated API contract before changing behavior.

## Backend workflow

1. Identify the authoritative owner: Medusa core, plugin, custom module, workflow, or HTTP adapter.
2. Trace validation, authentication, ownership, side effects, error behavior, retries, idempotency, and monetary units.
3. For API work, inspect `apps/storefront/openapidoc.json` and follow the [Swagger/OpenAPI policy](../api/swagger-openapi.md).
4. Make the smallest scoped change without bypassing services or workflows.
5. Update the one canonical document that owns changed behavior; link rather than duplicate.
6. Run the narrowest relevant tests/checks and `git diff --check`; report anything that cannot run.

## Definition of done

- [ ] Ownership and dependency direction remain clear.
- [ ] Validation, authentication, authorization, errors, and idempotency match the intended behavior.
- [ ] Persistence changes have forward migrations and appropriate seed/migration validation.
- [ ] API changes include Swagger metadata and a regenerated, manually verified `apps/storefront/openapidoc.json`.
- [ ] Rial/Toman boundaries and currency remain correct.
- [ ] Online payment, wallet checkout, and wallet top-up completion paths remain independent.
- [ ] Relevant automated or manual validation is recorded, including missing coverage.
- [ ] Canonical documentation and all affected links are updated.
- [ ] `git diff --check` passes and unrelated code is unchanged.

Topic-specific definitions of done in the [module guide](../modules/overview.md) and [Swagger/OpenAPI policy](../api/swagger-openapi.md) remain mandatory when applicable.

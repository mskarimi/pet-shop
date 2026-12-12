# Custom Medusa modules

Use a custom module only when Medusa core, the loyalty plugin, and existing project modules do not own the domain. Modules own their persistence and single-domain operations; workflows own multi-step or cross-module effects.

## Required structure for modules with persistence

```txt
src/modules/<domain>/
├── index.ts          # exported token + Module definition
├── service.ts        # MedusaService and domain methods
├── models/           # module-owned models
└── migrations/       # forward schema changes
```

Add `types.ts`, `errors.ts`, providers, data, or seeds only when used. Register the relative module path in `medusa-config.ts`; declare injected core dependencies there. Resolve services by the exported token, never a guessed folder/table name.

Use domain-specific folder, token, service/model, table, ID-prefix, query, and link names. Generic aliases can collide with Medusa-generated CRUD/graph/link names even when tables are prefixed. Prefer explicit model and table names and check neighboring modules.

Payment adapters use `ModuleProvider(Modules.PAYMENT, …)` with `index.ts` and `provider.ts`. Register them under the Payment module's provider configuration. Add transport, fixture and test files as needed. Keep business orchestration under `src/workflows` and storage in the owning module.

See the [module inventory and alignment tasks](alignment.md) for the reference layouts, exceptions, and implementation sequence.

## Boundaries

| Concern | Owner |
| --- | --- |
| Module-owned CRUD/invariants | Module service |
| HTTP/auth/serialization | Thin `src/api` route + central middleware |
| Cross-module/core sequence | Typed workflow and steps |
| Commerce effects | Existing Medusa/loyalty workflows and services |
| Public contract | Runtime schema + `src/api/openapi.ts` |

- Domain business logic MUST NOT live in route handlers.
- NEVER update core order, payment, fulfillment, or store-credit status directly from a route.
- Request every graph field read; narrow unknown results instead of using `any` or double casts.
- Do not create direct ORM relations across modules. No project Medusa link implementation exists; the first link API, aliases, migration/cascade behavior, and deletion ownership are **Needs verification**.
- Multiple service calls are not assumed transactional. Financial mutations must be atomic or compensatable and durably idempotent.

## Models, migrations, and seeds

Models and migrations MUST agree on fields, constraints, indexes, timestamps, relations, and deletion behavior. Add a new forward migration for every schema change; NEVER edit applied history. Apply with `pnpm --filter @petshop/backend migration`. Migration generation remains **Needs verification**.

Module reference seeds use stable identifiers and idempotent upsert-like behavior, create dependencies in order, and need an explicit package script. General commerce uses `seed`; locations use `seed:locations`. Transaction behavior, interrupted-run recovery, and production safety remain **Needs verification** per seed. See [migrations and seeds](../data/migrations-and-seeds.md).

## API and workflows

For HTTP exposure, add a filesystem route, sibling Zod schema, central auth/transformation, actor-derived ownership checks, stable errors/responses, and OpenAPI metadata. API work is incomplete until the generated `apps/storefront/openapidoc.json` is refreshed and verified; follow [Swagger/OpenAPI](../api/swagger-openapi.md).

Use workflows for multi-step orchestration, compensation, retries, and cross-module effects. Persistent state—not the development-only in-memory Jibimo map—must guard duplicate callbacks/actions. See [workflow conventions](../workflows/overview.md) and the shared [domain flows](../domains/README.md).

## New-module checklist

- [ ] Domain ownership does not duplicate core/plugin/existing modules.
- [ ] Domain-specific names, entry point, service, models, and config registration agree.
- [ ] Models and a new forward migration agree; fresh/upgrade paths are reviewed.
- [ ] Routes are thin; validation, authentication, authorization/ownership, and errors are explicit.
- [ ] Cross-module effects use workflows with compensation and idempotency.
- [ ] Seeds, if present, are repeatable and their environment safety is documented.
- [ ] Swagger and `openapidoc.json` match runtime behavior.
- [ ] Risk-proportionate unit, module, HTTP, workflow, migration, authorization, and retry tests exist or missing coverage is reported.
- [ ] Narrow checks, backend build, applicable migration validation, and `git diff --check` pass.

## Avoid

- Copying inline/manual validation, broad casts, generic model keys, or the historical redundant `deleted_at` migration.
- Treating template READMEs under `src/links`, `src/jobs`, `src/subscribers`, or `src/workflows` as project conventions.
- Scaffolding empty folders, assuming transactionality, or using an unreviewed seed in production.

Verified references include `src/modules/otp-auth`, `location`, `payment-result`, `wallet-top-up`, `order-cancellation`, `medusa-config.ts`, `src/api/middlewares.ts`, and `src/workflows`. Existing integration coverage is sparse; commands existing does not prove behavior is tested.

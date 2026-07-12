# Custom Medusa modules

This is the repository source of truth for application-defined Medusa v2 modules. It describes the common pattern verified in the current backend, calls out variations instead of silently standardizing them, and uses neutral names in examples.

## Purpose

A custom module owns a cohesive domain's persistence and reusable domain operations. Create one when the application needs its own durable records, module-scoped service API, or dependency-injected domain behavior that does not belong to Medusa core or an installed plugin.

Do not create a new module merely to organize code:

- Use an existing Medusa core or plugin module when it already owns the entity or commerce effect. This repository keeps carts, orders, payments, fulfillment, customers, and inventory in core modules and wallet balances/transactions in the loyalty plugin.
- Use a workflow for a multi-step business operation, especially one spanning modules or requiring compensation, retries, or durable orchestration.
- Use a workflow step for one composable unit of such orchestration, not as a second persistence layer.
- Use an API route only as the HTTP adapter: authentication, validated transport input, calling a service/workflow, and shaping the response.
- Use a utility for stateless transformation or calculation with no domain persistence or injected dependencies.
- Use a subscriber for a reaction to an emitted event. No project subscriber implementation currently establishes a local convention.
- Add a service method to an existing custom module when the behavior belongs to the same domain and data ownership boundary.

Keep unrelated payment, wallet, authentication, and other domains independent even if their routes or records look similar.

## Canonical module folder structure

The smallest verified structure is:

```text
src/modules/<module-name>/
├── index.ts                 # Required: token and default Module definition.
├── service.ts               # Required: default main service.
├── models/                  # Required when the module persists data.
│   └── <domain-record>.ts   # One default-exported model per file.
├── migrations/              # Required when the module has models/schema.
│   └── Migration<timestamp>.ts
├── types.ts                 # Optional: domain/service DTO and input/output types.
├── errors.ts                # Optional: stable domain errors and response mapping.
├── <utility>.ts             # Optional: module-local stateless helper.
├── providers/               # Conditional: a verified module-local adapter boundary.
├── data/                    # Conditional: checked-in seed/reference data.
├── seed.ts                  # Conditional: executable module initial-data seed.
└── __tests__/               # Optional but expected: colocated unit tests.
```

Single-file helpers and constants currently sit directly in the module root; no `constants/` or `utils/` directory convention was found, so do not invent one or create empty directories. `providers/` and `data/` are supported by one reference module each, so they are conditional rather than universal. Repositories, loaders, module-local workflows, links, subscribers, and scheduled jobs were not found in the reference modules and are not part of the canonical tree.

Application integrations remain outside the module:

- HTTP routes: `src/api/<route>/route.ts`
- route validators: usually beside the route as `validators.ts`
- central authentication/transformation: `src/api/middlewares.ts`
- cross-module orchestration: `src/workflows/<domain>/`
- module links: `src/links/`
- global/commerce seeds: `src/migration-scripts/`
- OpenAPI enrichment: `src/api/openapi.ts`

## Module entry point

Every persistence-backed application module uses `index.ts`, default-exports a `Module(...)` definition, and named-exports the exact container key. Use a domain-specific `UPPER_SNAKE_CASE` constant; the verified container values are lower camel case except for one single-word value.

```ts
import { Module } from "@medusajs/framework/utils"

import ModuleService from "./service"

export const MODULE_NAME = "customDomain"

export default Module(MODULE_NAME, {
  service: ModuleService,
})
```

Register the directory in `medusa-config.ts` using the repository's relative-resolution style:

```ts
modules: [
  {
    resolve: "./src/modules/<module-name>",
  },
]
```

If the service constructor injects core module services, declare those keys in the registration entry:

```ts
{
  resolve: "./src/modules/<module-name>",
  dependencies: [Modules.CUSTOMER],
}
```

This dependency declaration is verified in only one custom module but is required when using that injection pattern. Provider modules registered inside a core module's `options.providers` follow a different Medusa provider contract and should not be copied as the baseline for a data module.

Import the named token from the module entry point and the service type from `service.ts`. There is no module barrel exporting models, types, or helpers.

## Module service conventions

The established base pattern is a default-exported PascalCase class extending `MedusaService` with PascalCase model keys:

```ts
import { MedusaService } from "@medusajs/framework/utils"

import DomainRecord from "./models/domain-record"

class ModuleService extends MedusaService({ DomainRecord }) {
  async performDomainOperation(input: DomainInput): Promise<DomainOutput> {
    // Validate domain state and use generated CRUD methods here.
  }

  private normalizeInternalValue(value: string): string {
    return value.trim()
  }
}

export default ModuleService
```

`MedusaService` generates plural CRUD methods from each model key, such as `listDomainRecords`, `createDomainRecords`, and `updateDomainRecords`. Public domain methods use descriptive lower-camel-case verbs. Private helpers use TypeScript `private` and stay below public operations in the mature services.

For constructor injection, type dependencies by their actual container keys, call `super(dependencies, options)` first, and store only needed services/configuration:

```ts
type Dependencies = {
  [Modules.CUSTOMER]: ICustomerModuleService
}

constructor(dependencies: Dependencies, options?: ModuleOptions) {
  super(dependencies, options)
  this.customerService = dependencies[Modules.CUSTOMER]
}
```

Resolve the service with the exported token, never a guessed folder name or table name:

```ts
const moduleService = req.scope.resolve<ModuleService>(MODULE_NAME)
```

The same pattern applies to workflow/step and seed containers. Core services use `Modules.*`; framework resources use `ContainerRegistrationKeys.*` where available. Literal keys such as `"query"` occur in existing workflows but are not preferred when a typed constant exists.

Domain services may throw a typed domain error with a stable code and status mapping. Routes may translate that error to a stable JSON shape and map unexpected errors to a generic internal error after best-effort logging. Medusa workflows elsewhere use `MedusaError` for framework-level HTTP semantics. Choose one strategy per boundary and document its response contract.

No reference service explicitly opens or passes a transaction manager. `MedusaService` CRUD calls are used directly, while cross-module atomicity/compensation is delegated to workflows. Whether several generated CRUD calls inside one service method share a transaction is **Needs verification**; do not assume they do. Operations spanning modules or irreversible effects require a workflow and an explicit compensation/idempotency design.

## Model conventions

Put each model in `models/<kebab-case>.ts`, name the TypeScript value in PascalCase, and default-export it. The canonical declaration makes both the model/query name and physical table explicit:

```ts
const DomainRecord = model.define(
  { name: "CustomDomainRecord", tableName: "custom_domain_record" },
  {
    id: model.id({ prefix: "cdr" }).primaryKey(),
    external_key: model.text().unique(),
    state: model.text(),
    optional_note: model.text().nullable(),
    metadata: model.json().nullable(),
  }
)
```

Repository evidence establishes these rules:

- Physical table names are lowercase snake case and domain-prefixed (`custom_domain_record`), not generic nouns.
- IDs use `model.id({ prefix: "..." }).primaryKey()` with a short, domain-specific prefix.
- Medusa supplies `created_at`, `updated_at`, and soft-delete `deleted_at`; these do not appear in model property declarations but must appear in migrations.
- Required fields omit `.nullable()`; optional persisted fields explicitly add it.
- Simple unique fields use `.unique()` in the model and a filtered unique index (`where deleted_at is null`) in the migration.
- Query/filter indexes that are not expressible or visible in the model are created in migrations.
- Current state/category fields use `model.text()`, not database/model enums. Type unions may narrow service/API values, but database enforcement of those values is absent unless the migration proves otherwise.
- JSON metadata uses `model.json().nullable()` when the record genuinely needs structured diagnostic/provider data. Do not use metadata to avoid modeling fields required for constraints or queries.

For same-module relationships, the verified pattern uses `model.hasMany`/`model.belongsTo`, matching `mappedBy` values, an explicit `foreignKeyName`, and a migration foreign key. The observed parent-child relation cascades on update and delete. Cascading is domain-specific, not a default: decide it deliberately and make model intent and migration SQL agree.

Model naming has a real collision risk. One reference module uses generic TypeScript model keys (`Province`, `City`) even though its physical tables are prefixed. `MedusaService({ Province, City })` consequently generates generic service method stems, and generic graph/query aliases could overlap core/plugin aliases. **Should not be copied:** for new modules use a domain-specific model name such as `CustomDomainRecord`, plus an explicit `tableName`. Before adding graph queries or links, inspect the generated/linkable alias rather than assuming the table prefix prevents collisions.

## Migration conventions

Migrations live at `src/modules/<module-name>/migrations/Migration<14-digit-timestamp>.ts`, export a class with the same name, extend `Migration`, and implement `async up()` and `async down()`. They are module-scoped because Medusa discovers them through the registered module.

Current migrations use explicit SQL with `if exists`/`if not exists`. Tables include model fields plus `created_at`, `updated_at`, and nullable `deleted_at`. Index names use `IDX_<table>_<purpose>`; active-row uniqueness uses partial indexes excluding soft-deleted rows. `down()` reverses the migration, normally dropping child tables before parents.

The checked-in scaffold at `src/modules/README.md` documents `npx medusa db:generate <module-token>`, but the backend exposes no migration-generation package script and the reference migrations appear manually maintained. Therefore the generation command and expected generated diff are **Needs verification** before use. The verified apply command is:

```bash
pnpm --filter @petshop/backend migration
```

Never edit an already-applied historical migration. Add a new timestamped migration for a schema change. This rule also avoids repeating an existing inconsistency: one historical migration creates `deleted_at`, and the following migration conditionally adds it again. After any model change, inspect the proposed migration against the model, apply it to an appropriate database, test both fresh and upgraded schemas where possible, run the backend build/tests, and review the SQL and diff. Do not generate or apply migrations as part of a documentation-only task.

## API integration

Custom routes follow Medusa filesystem routing under `src/api`; a `route.ts` exports an HTTP method function, and `[parameter]` directories become path parameters. A thin route should:

1. rely on central middleware for authentication and Zod body/query transformation where configured;
2. derive the authenticated actor from `auth_context`, never from a client-supplied owner ID;
3. perform any ownership check not already guaranteed by the called workflow/service;
4. resolve the module service using its exported token, or invoke a workflow with `req.scope`;
5. return a deliberate status and stable response envelope;
6. translate known domain errors and allow/log unexpected failures without leaking internals.

Use `authenticate("customer", ["session", "bearer"])` in `src/api/middlewares.ts` for private Store APIs. Public callbacks are exceptional and must verify gateway/provider evidence themselves. Authentication does not replace ownership checks.

Prefer a Zod schema in a sibling `validators.ts`, wired with `validateAndTransformBody` or `validateAndTransformQuery`, then use `req.validatedBody`. Inline schemas/manual `safeParse` occur in the reference authentication routes, while the reference read-only location routes manually parse path/query strings. These are **Acceptable variation** for small public inputs but not the preferred new-route pattern because they duplicate transport handling and are not automatically captured from middleware by the OpenAPI generator.

Delegate one-module persistence and domain rules to the module service. Delegate multi-step, cross-module, commerce, retryable, or compensatable operations to a workflow. A route should not directly coordinate several module writes or mutate core commerce records. A workflow step is not normally called directly by a route; expose the containing workflow.

Use 2xx for successful contracts, 400 for invalid input/state, 401 for missing/invalid authentication, 403 for ownership/permission failure, 404 for absent resources, 409 for conflicting/in-progress idempotent operations, 429 for rate limits, and 5xx/502 for internal or upstream failures when the implementation supports those distinctions.

## Workflow integration

The two primary reference modules are not called from project workflows, so the repository's generic workflow pattern comes from `src/workflows` and other custom modules:

- Define cross-module orchestration with `createWorkflow("domain-operation", ...)` and return `WorkflowResponse`.
- Define steps with stable kebab-case names via `createStep("domain-operation-step", run, compensate?)`.
- Give workflow and step inputs/outputs named types rather than `any`; current `any` casts in mature financial workflows are a **Legacy pattern**, not a template.
- In a step, resolve a custom service with its exported module token and use core module interfaces/keys for core services.
- Keep domain persistence in module services; keep ordering, cross-module calls, core flows, and compensation in workflows.
- Return `StepResponse(result, compensationData)` when later failure needs cleanup or a durable failure marker.
- Compensation must be safe after partial execution. If an external/financial effect cannot be reversed safely, persist a manual-recovery state and block duplicate retry rather than pretending rollback succeeded.
- Design idempotency around durable business keys, unique constraints, terminal-state checks, and provider/reference verification. A retry must not duplicate a credit, payment, message, or other external effect.

Use existing Medusa core workflows/steps for core effects rather than recreating them. A workflow is not automatically one database transaction across modules or external systems; transaction boundaries and compensation behavior are **Needs verification** for each operation.

## Validation and types

The repository uses Zod v4. The preferred API convention is a schema exported from `validators.ts` beside the route and registered in `src/api/middlewares.ts`. The existing reference routes also contain local Zod schemas and manual primitive parsing; classify those as route-local/legacy variation, not a reason to duplicate schemas.

Keep type responsibilities distinct:

- Infer request types from the Zod schema where practical, or type `MedusaRequest<Body>` consistently with it.
- Put reusable service inputs, outputs, and persistence DTO shapes in the module's `types.ts`.
- Keep stable public response types explicit; do not expose persistence DTOs automatically.
- Reuse a single schema/type source where boundaries allow. `src/api/openapi.ts` currently repeats some route schemas manually, so changes must be synchronized and verified against generated JSON.
- Treat untrusted values as `unknown` and narrow them. Avoid `any`, double casts, and casts that hide query response uncertainty.
- For graph queries, type the result when possible and request every field the code reads. Do not assume a linked or core response shape.

Generated `MedusaService` method return types are currently cast to hand-written DTOs in one reference service and seed. This is an **Acceptable variation** only when framework inference is insufficient; keep the cast narrow and ensure the selected fields match the DTO.

## Links and cross-module relations

**Needs verification:** no project-defined link implementation exists under `src/links`; only Medusa's template README is present. Neither primary reference module links its records to core entities. Some custom records instead store core IDs as text, without referential integrity or graph traversal.

If a future domain genuinely needs a Medusa module link, verify the current Medusa v2.16 link API first, define it under `src/links/` with `defineLink`, use domain-specific linkable aliases, run the verified database migration command, and test creation, deletion, and graph querying. Decide which module owns each record and deletion behavior. Do not create a direct MikroORM relation between models owned by different modules, and do not invent a link merely to make an occasional lookup convenient.

The template documents link syncing via `npx medusa db:migrate`, while this repository's verified wrapper is `pnpm --filter @petshop/backend migration`; actual link registration/discovery and cascade behavior remain **Needs verification** until the first project link is implemented.

## Seeds and initial data

A module-owned reference dataset may live under `data/`, with a `seed.ts` that default-exports a Medusa Exec function receiving `{ container }`. Resolve the logger by `ContainerRegistrationKeys.LOGGER` and the service by the exported module token. The verified module seed is invoked by a dedicated package script:

```bash
pnpm --filter @petshop/backend seed:locations
```

That command is specific to an existing dataset; add and document a new package script before claiming an equivalent future-module command exists. General commerce initial data uses:

```bash
pnpm --filter @petshop/backend seed
```

The established module seed performs an upsert-like loop using stable domain codes: find existing records, update mutable values, and create missing records. Future seeds must be idempotent, respect unique constraints, handle concurrent/duplicate attempts deliberately, and create parents before children. The current seed runs sequentially and has no explicit transaction or environment guard. Production safety and behavior after a mid-seed failure are **Needs verification**; never assume a seed is production-safe solely because repeated normal runs are idempotent.

## Swagger/OpenAPI

`src/api/openapi.ts` scans Medusa core, the loyalty plugin, and application `src/api` route files. It captures schemas/authentication from registered middleware where possible, then manually enriches known custom operations and component schemas. `GET /api-docs` serves JSON and `/swagger` serves UI in development/local/test or when `ENABLE_API_DOCS=true`.

For each custom route:

1. register authentication and Zod validation in `src/api/middlewares.ts` where applicable;
2. add/update the manual operation mapping in `src/api/openapi.ts` for tags, summary, description, parameters, security implications, response statuses, and stable schemas;
3. ensure component schemas match actual request and response shapes;
4. run the backend and refresh the checked-in storefront snapshot with:

   ```bash
   pnpm --filter @petshop/storefront fetch-openapi
   ```

5. verify the exact path, method, auth, parameters, body, responses, and status codes in `apps/storefront/openapidoc.json`.

Frontend work must inspect that snapshot before assuming a contract. The generator's package-build scanning behavior can change with dependency layout, and inline validators are not automatically the single schema source; both are **Needs verification** when generated output is surprising.

## Testing strategy

Verified existing coverage is limited to one colocated unit spec for a stateless normalization helper. No service-level, module integration, HTTP integration, workflow, migration, authorization, seed, or OpenAPI contract tests were found for the primary reference modules. Do not describe the test scripts as evidence that those tests exist.

A future module should add, in proportion to behavior:

- unit tests for utilities, validation, state transitions, and typed domain errors;
- service/module integration tests for CRUD, filters, unique constraints, relationships, soft deletion, dependencies, and concurrent/idempotent calls;
- HTTP integration tests for request validation, status/response shapes, authentication, authorization/ownership, and unexpected-error handling;
- workflow tests for ordering, core-flow delegation, compensation, retries, partial failure, and idempotency;
- migration tests for a fresh database, upgrade from the prior migration, constraints/indexes, and `down()` where rollback is supported;
- seed tests for first run, repeat run, updates, duplicates, and partial prior data;
- OpenAPI/snapshot checks for route presence and contract accuracy.

Available backend commands are:

```bash
pnpm --filter @petshop/backend test:unit
pnpm --filter @petshop/backend test:integration:modules
pnpm --filter @petshop/backend test:integration:http
pnpm --filter @petshop/backend build
```

There is no backend lint or standalone typecheck script. A successful build is not documented as a dedicated typecheck substitute.

## Creating a new module

1. Confirm that no core/plugin module or existing custom module already owns the domain.
2. Choose a domain-specific kebab-case folder name, lower-camel-case module token, PascalCase service/model names, snake-case prefixed table, and unique ID prefix. Check aliases for collisions.
3. Create `src/modules/<module-name>/models/` and define only persistence the domain owns.
4. Create `service.ts`, extend `MedusaService`, and add typed domain methods. Declare constructor dependencies only when required.
5. Create `index.ts` with the exported token and default `Module` definition.
6. Register the module's relative path in `medusa-config.ts`; add `dependencies` for injected core modules.
7. Add a new module-scoped timestamped migration matching the models. Do not edit history. Migration generation is **Needs verification**; migration application uses the backend `migration` script.
8. Put cross-module/core orchestration in typed workflows/steps with compensation and idempotency; keep single-domain persistence in the service.
9. If HTTP is needed, add filesystem routes, sibling Zod validators, central middleware authentication/transformation, ownership checks, and stable response/error shapes.
10. Add/update `src/api/openapi.ts`; with a running backend, refresh and inspect `apps/storefront/openapidoc.json`.
11. If initial data is required, add an idempotent Medusa Exec seed and an explicit package script; document environment and production safety.
12. Add the relevant unit, module integration, HTTP, workflow, migration, authorization, and idempotency tests.
13. Run the narrow backend tests, build, migration validation in an appropriate environment, `git diff --check`, and any documentation lint command that exists at that time. Record commands that cannot run.
14. Update this document if the implementation establishes a new reusable convention.

## Definition of done

- [ ] Domain ownership is clear and does not duplicate core, plugin, or existing-module responsibility.
- [ ] The module is registered and its exported token resolves the intended service.
- [ ] Constructor dependencies are declared in configuration and typed.
- [ ] Models, migration SQL, timestamps, constraints, indexes, relations, and deletion behavior agree.
- [ ] Fresh and upgrade migrations have been validated; historical migrations were not edited.
- [ ] APIs use Zod validation, correct authentication, actor-derived ownership checks, stable responses, and deliberate statuses.
- [ ] Routes are thin; core/cross-module effects use existing services and workflows.
- [ ] Workflow compensation, transaction boundaries, partial failure, and idempotency have been considered and tested.
- [ ] Seeds, if any, are repeatable and their environment/production safety is documented.
- [ ] OpenAPI enrichment and `apps/storefront/openapidoc.json` match the implementation.
- [ ] Appropriate unit, module, HTTP, workflow, migration, validation, authorization, and idempotency tests exist.
- [ ] Backend build and the narrowest test commands pass; absence of backend lint/typecheck is recorded.
- [ ] `git diff --check` passes and relevant documentation is updated.

## Common mistakes

Repository-specific findings:

- **Should not be copied:** generic model keys can create ambiguous generated CRUD, graph, or link aliases even when tables are prefixed. Prefer explicit, domain-specific model names and table names.
- **Should not be copied:** resolving by a guessed folder/table name instead of the exported module token risks the wrong container key; existing tokens are not uniformly identical to folders.
- **Legacy pattern:** inline/manual route validation duplicates schemas and prevents automatic middleware metadata capture. Prefer sibling validators plus central transformation.
- **Legacy pattern:** broad `any` and double casts in workflows/query results hide contract and alias errors. Use typed inputs, outputs, module interfaces, and selected graph fields.
- **Migration inconsistency:** one historical pair redundantly creates and then conditionally re-adds `deleted_at`. Add forward migrations; do not repair applied history in place.
- **Missing coverage:** the reference services, routes, migrations, seeds, and authorization behavior lack automated integration coverage.
- **Missing project pattern:** no real module links, loaders, subscribers, or scheduled jobs exist; copying template READMEs as if they were application behavior is incorrect.

General recommendations supported by the architecture:

- Do not put orchestration or direct core-record mutation in route handlers; use services/workflows and existing core flows.
- Keep the exported token, configuration dependency list, resolution key, service name, model name, table, migration, query/link alias, workflow/step name, route path, validator, and OpenAPI operation deliberately consistent.
- Do not assume several service calls are transactional; design workflow compensation and durable idempotency.
- Do not forget authentication, ownership, Swagger enrichment, snapshot refresh, or documented statuses.
- Do not create non-idempotent seeds or run an unreviewed seed in production.
- Do not duplicate request/domain/response types without an explicit boundary reason.
- Do not create direct cross-module ORM relations or couple unrelated domains for convenience.

## Consistency review

| Pattern or difference | Classification | Decision for new modules |
| --- | --- | --- |
| `index.ts`, exported token, default `Module(...)`, default service | Canonical | Required. |
| `MedusaService({ PascalCaseModel })` and module-local models/migrations | Canonical | Required for persistence-backed modules. |
| Lower-camel module token versus a single-word token | Acceptable variation | Prefer descriptive lower camel case; always import the constant. |
| Explicit `{ name, tableName }` model declaration versus string declaration | Acceptable variation in existing code | Prefer explicit domain-specific name/table for collision clarity. |
| Core service constructor injection in only one reference module | Acceptable variation | Use only when needed and declare `dependencies` in config. |
| `types.ts`, `errors.ts`, `providers/`, `data/`, and `seed.ts` present only where needed | Acceptable variation | Add conditionally; do not scaffold empty folders. |
| Inline Zod/manual parsing versus sibling validator plus middleware | Legacy pattern | Prefer sibling schema and central middleware for new body/query contracts. |
| Generic model keys for common nouns | Should not be copied | Prefix model/query/link names by domain. |
| Redundant later `deleted_at` migration | Legacy pattern | Preserve history; do not reproduce it. |
| Hand-written migration DTO casts and workflow `any` | Legacy pattern | Narrow types and casts in new work. |
| Transactions across multiple generated service calls | Needs verification | Do not assume atomicity; use workflow design and tests. |
| Module links and graph aliases | Needs verification | No project implementation exists; verify before first use. |
| Production seed safety and interrupted-run recovery | Needs verification | Review and test per seed before production use. |
| Migration generation command/output | Needs verification | Only migration application has a verified package script. |

## Reference implementations inspected

The following are evidence, not module-specific templates:

- `src/modules/otp-auth/`: entry/service dependency injection, explicit model/table naming, two historical migrations, typed errors and DTOs, a provider adapter, root utility, unit test, and Store API consumers under `src/api/store/auth/otp/`.
- `src/modules/location/`: multi-model service, same-module relationship, module-local dataset/idempotent seed, typed store DTOs/errors, migration constraints, and Store API consumers under `src/api/store/locations/`.
- `medusa-config.ts`: application module registration, declared core dependencies, plugin registration, and the separate payment-provider registration shape.
- `src/api/middlewares.ts` and `src/api/openapi.ts`: preferred central auth/validation pattern and custom OpenAPI generation/enrichment.
- `src/workflows/`, especially `src/workflows/order-cancellation/cancel-order-to-wallet.ts`: actual workflow/step naming, container resolution, core-flow delegation, compensation, and idempotency patterns, including legacy typing that should not be copied.
- `src/modules/payment-result/`, `src/modules/wallet-top-up/`, and `src/modules/order-cancellation/`: corroborating single-model module, table, index, migration, token, and service patterns.
- `src/links/README.md`, `src/subscribers/README.md`, and `src/jobs/README.md`: template-only evidence confirming that no project implementation establishes those conventions yet.
- `package.json`, `apps/backend/package.json`, `docs/testing-strategy.md`, and `apps/backend/docs/api/swagger-openapi.md`: verified commands, coverage limits, and OpenAPI workflow.

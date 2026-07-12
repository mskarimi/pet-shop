# Backend agent guide

Read the root [agent guide](../../AGENTS.md) first.

- Follow Medusa v2 structure: custom HTTP in `src/api`, validation/auth in `src/api/middlewares.ts`, orchestration in `src/workflows`, persistence in `src/modules`, registrations in `medusa-config.ts`.
- Use core/loyalty workflows and module services for commerce effects. Never mutate order/payment/store-credit records directly from routes.
- Keep custom routes thin and authenticated where middleware specifies. Add/update zod validators and `src/api/openapi.ts` metadata with contract changes.
- Monetary values are integer Rial; currency is lowercase `irr`. Preserve exact amount/currency/reference checks.
- Preserve idempotency guards in payment callback, wallet checkout, top-up, and cancellation. Treat partial financial failure as a manual-recovery state unless code proves safe retry.
- Do not combine online order payment, wallet checkout, or wallet top-up pipelines. No callback creates fulfillment.
- Models require migrations. Modules require registration and exports following adjacent modules.

## Swagger/OpenAPI requirement

Any change that creates, modifies, or removes a backend API contract is incomplete until its Swagger/OpenAPI definition is updated and the final generated contract is verified in `apps/storefront/openapidoc.json`. Verify path, method, parameters/body, authentication, success/error responses, nullability, dates, and monetary units. Follow [the mandatory API Swagger/OpenAPI policy](docs/api/swagger-openapi.md).

Commands: `pnpm --filter @petshop/backend dev`, `build`, `migration`, `test:unit`, `test:integration:modules`, `test:integration:http`, `seed`, and `seed:locations`. There is no backend lint or standalone typecheck script.

## Backend documentation

Start with the [documentation index](docs/README.md).

Mandatory references:

- Architecture: [overview](docs/architecture/overview.md)
- Modules: [custom module guide](docs/modules/overview.md)
- APIs and Swagger/OpenAPI: [contract policy](docs/api/swagger-openapi.md)
- Workflows: [orchestration overview](docs/workflows/overview.md)
- Domain flows: [domain flow map](docs/domains/README.md)
- Data and migrations: [migrations and seeds](docs/data/migrations-and-seeds.md)
- Testing: [backend testing](docs/engineering/testing.md)
- Task workflow and definition of done: [backend task workflow](docs/engineering/task-workflow.md)

# Backend agent guide

Read the root [agent guide](../../AGENTS.md), then use the [task-based backend index](docs/README.md). Read only the task-relevant guides.

## Non-negotiable rules

- **Documentation is mandatory:** before creating or updating any `*.md`, inspect the docs structure and canonical topic location; check for existing coverage; then read and follow [documentation standards](docs/governance/documentation-standards.md). Do not create duplicate docs. For updates, read the file, retain valid constraints, replace obsolete content, remove duplication, and keep it compact. Do not change Markdown for trivial code changes with no architecture, contract, business-rule, API, operational, security, edge-case, or maintainability-critical impact.
- Follow Medusa v2 boundaries. Before editing, inspect the route, middleware/schema, workflow, module service/model, caller, persistence, and generated contract relevant to the behavior.
- Keep routes thin. Domain logic belongs in services; multi-step/cross-module orchestration belongs in workflows. NEVER bypass Medusa/core/loyalty workflows with direct order, payment, fulfillment, or store-credit status updates.
- Preserve module boundaries and use domain-specific identifiers to avoid generated alias collisions. Model changes REQUIRE a new forward migration; NEVER edit applied migration history.
- Payment, wallet, callback, refund/cancellation, and cart-completion mutations MUST be atomic or compensatable and durably idempotent. Repeated callbacks or requests MUST NOT duplicate orders, debits, credits, captures, or refunds.
- Online order payment, wallet checkout, and wallet top-up are independent pipelines. Do not merge callbacks or completion logic. Payment completion never implies or creates fulfillment.
- Persisted/API money is integer Rial; currency is lowercase `irr`. Preserve exact amount, currency, and reference checks.
- Authentication, authorization/ownership, runtime validation, and safe error behavior are backend responsibilities. Public callbacks MUST validate transaction and verification values.
- Any API contract change is incomplete until implementation, runtime schema, Swagger/OpenAPI, and `apps/storefront/openapidoc.json` agree. Regenerate only from a running backend; NEVER hand-edit the snapshot. Follow [Swagger/OpenAPI](docs/api/swagger-openapi.md).

## Validation

Run the narrowest applicable `build`, `test:unit`, `test:integration:modules`, or `test:integration:http`, plus migration validation when models change, then `git diff --check`. There is no backend lint or standalone typecheck script. Report unavailable checks and missing coverage, especially duplicate/retry and partial-failure cases.

Canonical guides: [modules](docs/modules/overview.md), [workflows](docs/workflows/overview.md), [migrations/seeds](docs/data/migrations-and-seeds.md), [domain flows](docs/domains/README.md), [testing](docs/engineering/testing.md), and [task completion](docs/engineering/task-workflow.md).

# Backend documentation

This is the canonical entry point for developers and coding agents working on the Medusa backend. Read the nearest [`AGENTS.md`](../AGENTS.md) first: it contains concise, enforceable rules. These documents provide the detailed rationale, verified patterns, domain context, and maintenance guidance behind those rules.

Repository-wide documents remain canonical for concerns shared with the storefront. They are linked here rather than copied.

## Documentation map

### Governance

- [Documentation standards](governance/documentation-standards.md) — placement, naming, ownership, status, lifecycle, and documentation completion rules.

### Architecture

- [Backend architecture](architecture/overview.md) — system boundaries, sources of truth, Medusa integration, and dependency direction.

### Engineering standards

- [Medusa conventions](engineering/conventions.md) — concise backend implementation conventions.
- [Backend testing](engineering/testing.md) — available checks, coverage expectations, and known gaps.
- [Task workflow and definition of done](engineering/task-workflow.md) — backend planning, validation, and completion criteria.

### Modules and data

- [Custom Medusa modules](modules/overview.md) — module ownership, structure, registration, services, models, links, seeds, tests, and reusable patterns.
- [Migrations and seeds](data/migrations-and-seeds.md) — schema-evolution and initial-data responsibilities, commands, and safety rules.

### APIs and contracts

- [Swagger/OpenAPI policy](api/swagger-openapi.md) — canonical API-contract workflow, authentication/schema requirements, generated snapshot, and review checklists.

### Workflows and orchestration

- [Workflow overview](workflows/overview.md) — verified checkout, cancellation, and online-completion orchestration and idempotency constraints.

### Domain behavior

- [Domain flow map](domains/README.md) — backend-relevant checkout, payments, wallet, cancellation, shipping, and money sources of truth.

## Read this before…

| Before working on | Read |
| --- | --- |
| A new custom module | [module guide](modules/overview.md), [migrations and seeds](data/migrations-and-seeds.md), [architecture](architecture/overview.md) |
| A new or changed API endpoint | [Medusa conventions](engineering/conventions.md), [Swagger/OpenAPI policy](api/swagger-openapi.md) |
| A payment flow | [domain flow map](domains/README.md), [workflow overview](workflows/overview.md), [money rules](../../../docs/money-and-currency.md) |
| A wallet flow or top-up | [domain flow map](domains/README.md), [workflow overview](workflows/overview.md), [money rules](../../../docs/money-and-currency.md) |
| A database model, migration, or seed | [module guide](modules/overview.md), [migrations and seeds](data/migrations-and-seeds.md) |
| A workflow or compensating step | [workflow overview](workflows/overview.md), [module guide](modules/overview.md) |
| Backend testing | [backend testing](engineering/testing.md), [repository testing strategy](../../../docs/testing-strategy.md) |
| Backend task planning or review | [task workflow and definition of done](engineering/task-workflow.md) |

## Precedence

When guidance conflicts, use this order:

1. Explicit task instructions.
2. The nearest `AGENTS.md`.
3. Canonical backend documentation linked from this index.
4. Existing verified code patterns.
5. Legacy documents only when explicitly referenced.

Do not resolve a `Needs verification` item by guessing. Inspect the implementation and either update the canonical document with evidence or report the uncertainty.

## Ownership and updates

The team changing an implementation behavior owns the corresponding documentation update. Update the canonical topic document in the same change, repair moved links across the repository, and link to shared rules instead of copying them. Update `AGENTS.md` only when a concise mandatory rule must guide every relevant task.

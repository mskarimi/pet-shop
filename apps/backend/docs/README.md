# Backend documentation

Read [`../AGENTS.md`](../AGENTS.md) first. Use this index for task-specific reading; verify guidance against affected routes, middleware, workflows, modules, persistence, and callers.

## Read before

| Task | Required documents |
| --- | --- |
| Add/change endpoint | [Swagger/OpenAPI](api/swagger-openapi.md), [conventions](engineering/conventions.md) |
| Add/change module | [modules](modules/overview.md), [migrations/seeds](data/migrations-and-seeds.md) |
| Add/change workflow | [workflows](workflows/overview.md), relevant [domain flow](domains/README.md) |
| Change payment/wallet/top-up | Relevant [domain flow](domains/README.md), [workflows](workflows/overview.md), [money](../../../docs/money-and-currency.md) |
| Change cancellation/refund | [cancellation flow](../../../docs/flows/order-cancellation.md), [workflows](workflows/overview.md) |
| Change shipping/fulfillment | [shipping flow](../../../docs/flows/shipping.md), [architecture](architecture/overview.md) |
| Change model/migration/seed | [migrations/seeds](data/migrations-and-seeds.md), [modules](modules/overview.md) |
| Plan/review/validate | [task completion](engineering/task-workflow.md), [testing](engineering/testing.md) |

## Document map

- [Architecture](architecture/overview.md) — ownership and dependency boundaries.
- [Modules](modules/overview.md) — module structure, naming, persistence, API/workflow integration.
- [Swagger/OpenAPI](api/swagger-openapi.md) — canonical contract and snapshot workflow.
- [Workflows](workflows/overview.md) — orchestration, compensation, retries, idempotency.
- [Migrations and seeds](data/migrations-and-seeds.md) — schema history and repeatable data setup.
- [Domain flow map](domains/README.md) — checkout, payment, wallet, cancellation, and fulfillment.
- [Conventions](engineering/conventions.md), [testing](engineering/testing.md), and [task completion](engineering/task-workflow.md).
- [Documentation standards](governance/documentation-standards.md).

Shared sources: [repository architecture](../../../docs/architecture.md), [API conventions](../../../docs/api-conventions.md), [money](../../../docs/money-and-currency.md), and [testing](../../../docs/testing-strategy.md).

When guidance conflicts: explicit task instructions, nearest `AGENTS.md`, canonical topic guide, then verified code. Keep unresolved evidence labeled **Needs verification**; do not guess.

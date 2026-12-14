# Storefront documentation

Read [`../AGENTS.md`](../AGENTS.md) first. This index enables selective reading; verify guidance against the affected route, component, hook, service, contract, and caller.

## Read before

| Task | Required documents |
| --- | --- |
| Add/change API call | [API services](data/api-services.md), [React Query](data/data-fetching.md) |
| Query or mutation | [React Query](data/data-fetching.md), [errors](data/error-handling.md) |
| Login, logout or session-dependent caching | [Next.js session cache](data/nextjs-session-cache.md), [React Query session cache](data/data-fetching.md#session-dependent-cache) |
| Route/page or hydration | [routing](platform/routing.md), [server/client boundaries](platform/server-client-boundaries.md) |
| Component/form/dialog | [components](patterns/component-patterns.md), [forms](ui/forms-and-validation.md), [accessibility](ui/accessibility.md) |
| RTL/responsive UI | [i18n/RTL](ui/i18n-and-rtl.md), [styling/responsive](ui/styling-and-responsive.md) |
| Money/date display | [money](formatting/money.md), [dates](formatting/dates-and-time.md) |
| Commerce/payment result | Relevant [shared flow](../../../docs/flows/checkout.md), [security](quality/security.md), [React Query](data/data-fetching.md) |
| Folder placement/refactor | [folder structure](structure/folder-structure.md), [architecture](architecture/overview.md) |
| Planning/review | [task planning](engineering/task-planning.md), [definition of done](engineering/definition-of-done.md) |

## Document map

- Architecture: [overview](architecture/overview.md), [blog system](architecture/blog-system.md), [folder structure](structure/folder-structure.md), [state ownership](state/state-management.md).
- Engineering: [conventions](engineering/conventions.md), [anti-patterns](engineering/anti-patterns.md), [pattern catalog](patterns/overview.md), [component patterns](patterns/component-patterns.md).
- Data: [API integration](data/api-integration.md), [API services](data/api-services.md), [React Query](data/data-fetching.md), [errors](data/error-handling.md).
- Platform: [routing](platform/routing.md), [server/client boundaries](platform/server-client-boundaries.md), [environment/config](platform/environment-and-config.md).
- Service gateway contract: [same-origin service routing](platform/service-routing.md).
- UI: [forms](ui/forms-and-validation.md), [i18n/RTL](ui/i18n-and-rtl.md), [styling/responsive](ui/styling-and-responsive.md), [accessibility](ui/accessibility.md), [home hero](ui/home-hero-redesign.md).
- Formatting/quality: [money](formatting/money.md), [dates](formatting/dates-and-time.md), [testing](quality/testing.md), [performance](quality/performance.md), [security](quality/security.md).
- Governance: [documentation standards](governance/documentation-standards.md).

Shared canonical sources: [API conventions](../../../docs/api-conventions.md), [domain flows](../../../docs/domain-rules.md), [money](../../../docs/money-and-currency.md), [testing](../../../docs/testing-strategy.md), and [task workflow](../../../docs/task-workflow.md). Backend behavior starts at the [backend index](../../backend/docs/README.md).

When guidance conflicts: explicit task instructions, nearest `AGENTS.md`, canonical topic guide, then verified code. Keep unresolved evidence labeled **Needs verification**; do not guess.

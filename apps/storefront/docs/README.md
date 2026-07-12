# Storefront documentation

This directory is the operational source of truth for changes to `apps/storefront`. It records verified repository structure and behavior; it is not a replacement for inspecting the code involved in a task.

## Precedence

1. User task instructions.
2. The nearest `AGENTS.md` (start with [`../AGENTS.md`](../AGENTS.md)).
3. This frontend documentation.
4. Existing code conventions, after comparing more than one implementation.

## Document map

| Task | Read |
| --- | --- |
| Orient or place files | [Architecture](architecture.md), [folder structure](folder-structure.md), [conventions](conventions.md) |
| Plan or review a change | [Task planning](task-planning.md), [patterns](patterns.md), [definition of done](definition-of-done.md), [anti-patterns](anti-patterns.md) |
| Build UI | [Component patterns](component-patterns.md), [styling](styling-and-responsive.md), [accessibility](accessibility.md) |
| Change a route/render boundary | [Routing](routing.md), [server/client boundaries](server-client-boundaries.md), [performance](performance.md) |
| Fetch or mutate data | [Data fetching](data-fetching.md), [API integration](api-integration.md), [API services](api-services.md), [state management](state-management.md), [error handling](error-handling.md) |
| Build a form | [Forms and validation](forms-and-validation.md), [i18n and RTL](i18n-and-rtl.md) |
| Handle commerce values | [Money and dates](money-date-formatting.md), [security](security.md) |
| Configure or validate | [Environment and config](environment-and-config.md), [testing](testing.md) |

Repository-wide references: [root architecture](../../../docs/architecture.md), [API conventions](../../../docs/api-conventions.md), [domain rules](../../../docs/domain-rules.md), [money rules](../../../docs/money-and-currency.md), [testing strategy](../../../docs/testing-strategy.md), and [task workflow](../../../docs/task-workflow.md). For backend behavior, start with the [backend documentation index](../../backend/docs/README.md), [backend architecture](../../backend/docs/architecture/overview.md), nearest backend `AGENTS.md`, and implementation.

When architecture changes, update the owning detailed document, its links here, and concise enforceable rules in `../AGENTS.md` only if agent behavior must change. Do not duplicate the explanation across documents.

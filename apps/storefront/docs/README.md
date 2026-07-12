# Storefront documentation

## Purpose

This is the canonical entry point for documentation about `apps/storefront`. It is for developers and coding agents planning, implementing, or reviewing frontend work. Read the task-relevant documents before changing code, then verify their claims against the route, view, component, hook, service, contract, and caller involved.

[`../AGENTS.md`](../AGENTS.md) is the concise operational rule set that must be followed on every storefront task. Detailed rationale, examples, classifications, and maintenance guidance belong here under `docs`; do not duplicate them in `AGENTS.md`.

## Documentation map

### Governance

- [Documentation standards](governance/documentation-standards.md) — placement, naming, links, lifecycle, and reorganization checks.

### Architecture and structure

- [Architecture overview](architecture/overview.md) — system responsibilities, layers, dependencies, and sources of truth.
- [Folder structure](structure/folder-structure.md) — source tree, file placement, naming, exports, and co-location.

### Engineering

- [Conventions](engineering/conventions.md) — evidence-based TypeScript, naming, import, export, and error conventions.
- [Task planning](engineering/task-planning.md) — investigation scope, change planning, risks, and stop conditions.
- [Definition of done](engineering/definition-of-done.md) — task-specific completion and validation checklists.
- [Anti-patterns](engineering/anti-patterns.md) — patterns that are legacy, unsafe, or should not be copied.

### Implementation patterns

- [Pattern catalog](patterns/overview.md) — route/view, hydration, query, mutation, states, dialogs, responsive actions, authentication, and payment-result composition.
- [Component patterns](patterns/component-patterns.md) — reusable versus feature components, boundaries, loading states, and extraction criteria.

### Data and APIs

- [API integration](data/api-integration.md) — transport clients, authentication headers, OpenAPI workflow, and integration boundaries.
- [API services](data/api-services.md) — detailed service ownership, contract typing, request construction, and review rules.
- [Data fetching and React Query](data/data-fetching.md) — query keys, options, hydration, pagination, mutations, and invalidation.
- [Error handling](data/error-handling.md) — normalized errors and presentation-boundary feedback.

### Next.js platform

- [Server/client boundaries](platform/server-client-boundaries.md) — Server Component ownership, client boundaries, serialization, and hydration.
- [Routing](platform/routing.md) — App Router layouts, route groups, slots, parameters, redirects, and route states.
- [Environment and configuration](platform/environment-and-config.md) — environment exposure, framework configuration, and available scripts.

### UI and localization

- [Styling and responsive behavior](ui/styling-and-responsive.md) — Tailwind, breakpoints, mobile-first layout, RTL-safe styling, and review states.
- [Forms and validation](ui/forms-and-validation.md) — React Hook Form, Zod, normalization, errors, and form lifecycle.
- [i18n and RTL](ui/i18n-and-rtl.md) — i18next resources, Persian copy, directionality, and digit handling.
- [Accessibility](ui/accessibility.md) — semantics, names, focus, status, keyboard behavior, and RTL considerations.

### State and formatting

- [State management](state/state-management.md) — ownership of server, local, form, URL, provider, cookie, and persistent state.
- [Money formatting](formatting/money.md) — Rial persistence, Toman display/input, and conversion boundaries.
- [Dates and time](formatting/dates-and-time.md) — verified Persian formatting and unresolved timezone/calendar policy.

### Quality

- [Testing and validation](quality/testing.md) — available checks, missing test infrastructure, and future coverage areas.
- [Performance](quality/performance.md) — verified rendering, caching, image, pagination, and loading practices.
- [Security](quality/security.md) — secrets, cookies, redirects, sensitive data, and payment-result trust boundaries.

Repository-wide sources remain authoritative for cross-application rules: [architecture](../../../docs/architecture.md), [API conventions](../../../docs/api-conventions.md), [domain rules](../../../docs/domain-rules.md), [money and currency](../../../docs/money-and-currency.md), [testing strategy](../../../docs/testing-strategy.md), and [task workflow](../../../docs/task-workflow.md). For backend behavior, start with the [backend documentation index](../../backend/docs/README.md) and [backend architecture](../../backend/docs/architecture/overview.md).

## Read this before…

| Before working on | Read |
| --- | --- |
| New route or page | [Architecture](architecture/overview.md), [routing](platform/routing.md), [patterns](patterns/overview.md) |
| New shared component | [Component patterns](patterns/component-patterns.md), [styling](ui/styling-and-responsive.md), [accessibility](ui/accessibility.md) |
| New API integration | [API integration](data/api-integration.md), [API services](data/api-services.md), [data fetching](data/data-fetching.md) |
| Query or mutation | [Data fetching and React Query](data/data-fetching.md), [error handling](data/error-handling.md) |
| Form or dialog | [Forms and validation](ui/forms-and-validation.md), [component patterns](patterns/component-patterns.md), [accessibility](ui/accessibility.md) |
| Server/client change | [Server/client boundaries](platform/server-client-boundaries.md), [routing](platform/routing.md) |
| RTL or responsive UI | [Styling](ui/styling-and-responsive.md), [i18n and RTL](ui/i18n-and-rtl.md) |
| Money or date display | [Money](formatting/money.md), [dates and time](formatting/dates-and-time.md) |
| Frontend task planning | [Task planning](engineering/task-planning.md), [definition of done](engineering/definition-of-done.md) |
| Performance task | [Performance](quality/performance.md), [server/client boundaries](platform/server-client-boundaries.md) |
| Security-sensitive UI | [Security](quality/security.md), [API integration](data/api-integration.md) |

## Precedence rules

1. Explicit task instructions.
2. The nearest `AGENTS.md`.
3. Canonical frontend documentation linked from this index.
4. Existing verified code patterns.
5. Legacy documents or patterns only when explicitly required.

Status labels have repository-specific meaning: `Canonical`, `Common`, `Acceptable variation`, `Legacy`, `Needs verification`, `Should not be copied`, and `Deprecated`. Do not turn an observation or legacy example into a rule.

## Documentation update policy

When an implementation pattern changes, update its one canonical document and all affected links. Do not repeat the new policy in multiple topic files. Update `../AGENTS.md` only when the rule must be enforced on every storefront task. Mark unresolved or insufficiently evidenced behavior as `Needs verification`; do not guess. Follow the [documentation standards](governance/documentation-standards.md) when adding, moving, merging, splitting, deprecating, or removing documentation.

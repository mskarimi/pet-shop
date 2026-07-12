# Storefront agent guide

Read the root [agent guide](../../AGENTS.md) first. Prefer the smallest complete change and do not migrate legacy code incidentally.

## Mandatory operating rules

- Trace the route, view, components, hook/options, query keys, service/data wrapper, caller, translations, responsive states, tests, and `openapidoc.json` before changing behavior. Inspect backend implementation when contract behavior is unclear.
- Before adding or changing `src/lib/api/services`, verify the exact endpoint in `openapidoc.json`: method, path/query parameters, body, authentication, response schema/statuses, nullability, and monetary units.
- Keep routes server-first and thin. Put `"use client"` at the lowest interactive boundary; keep cookie/JWT helpers and authenticated orchestration server-only.
- Put endpoint shapes in `src/lib/api/services`, server orchestration/cache tags in `src/lib/data` or an existing feature server service, client server-state behavior in `src/queries`, and query keys only in `src/queries/keys.ts`. Trace every affected cache after mutations.
- Put new static UI copy in `src/lib/i18n/locales/fa/common.json`; preserve i18next, Persian, RTL, logical layout, long text, and mobile/desktop states.
- API and persisted money is Rial (`irr`); display and user top-up input are Toman. Use `convertToLocale` and convert input only at the verified boundary.
- Keep online payment, wallet checkout, and wallet top-up callbacks and completion logic independent.
- Do not add a UI or other library without explicit approval. Validate with the narrowest verified scripts and `git diff --check`; report unavailable checks and unchanged critical flows.

## Frontend documentation

Start with the [documentation index](docs/README.md).

Mandatory references:

- [Architecture](docs/architecture/overview.md)
- [Folder structure](docs/structure/folder-structure.md)
- [Conventions](docs/engineering/conventions.md)
- [Patterns](docs/patterns/overview.md)
- [API services](docs/data/api-services.md)
- [Data fetching and React Query](docs/data/data-fetching.md)
- [Server/client boundaries](docs/platform/server-client-boundaries.md)
- [Styling and responsive behavior](docs/ui/styling-and-responsive.md)
- [i18n and RTL](docs/ui/i18n-and-rtl.md)
- [Money formatting](docs/formatting/money.md) and [dates and time](docs/formatting/dates-and-time.md)
- [Testing](docs/quality/testing.md)
- [Task planning](docs/engineering/task-planning.md)
- [Definition of done](docs/engineering/definition-of-done.md)

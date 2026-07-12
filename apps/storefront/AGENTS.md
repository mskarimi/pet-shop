# Storefront agent guide

Read the root [agent guide](../../AGENTS.md) first.

- Before coding, trace the route, view, components, hook/options, query keys, service/data wrapper, caller, translations, responsive states, tests, and `openapidoc.json`. Inspect backend implementation when contract behavior is unclear.
- Keep routes server-first and thin. Put `"use client"` at the lowest interactive boundary; keep cookie/JWT helpers and authenticated orchestration server-only.
- Put endpoint shapes in `src/lib/api/services`, server orchestration/cache tags in `src/lib/data` or an existing feature server service, and client server-state behavior in `src/queries`.
- Before adding or changing a function under `src/lib/api/services`, inspect the exact endpoint in `openapidoc.json`; verify method, path/query parameters, body, authentication, response schema/statuses, nullability, and monetary units. Follow the [API service guide](docs/api-services.md).
- Add/reuse keys only in `src/queries/keys.ts`. Trace all affected caches after mutations; preserve server and client active-cart cleanup after completion.
- Put new static UI copy in `src/lib/i18n/locales/fa/common.json`; preserve Persian, RTL, logical layout, long text, and mobile/desktop states.
- API/persisted money is Rial (`irr`); display and user top-up input are Toman. Use `convertToLocale` and convert input only at the verified boundary.
- Do not add a library without explicit user approval. Make the smallest complete change and do not migrate `src/modules` incidentally.
- Validate with the narrowest verified scripts, then `git diff --check`. There is no storefront test/typecheck script; build ignores TypeScript errors. Report commands/results, manual checks, assumptions, and unchanged critical flows.

Start with the [documentation index](docs/README.md), especially [task planning](docs/task-planning.md), [patterns](docs/patterns.md), and [definition of done](docs/definition-of-done.md).

# Storefront agent guide

Read the root [agent guide](../../AGENTS.md), then use the [task-based documentation index](docs/README.md). Read only the guides required for the task.

## Project skills

Skills live in `.codex/skills/` and apply only to this storefront. Use the matching skill in addition to these always-on rules:

| Skill | Purpose and when to apply |
| --- | --- |
| `next-best-practices` | Next.js 15 App Router routes, layouts, rendering, caching, metadata, server/client boundaries, or hydration. |
| `react-best-practices` | React 19 components, hooks, client data flows, composition, or rendering performance. |
| `typescript-best-practices` | TypeScript contracts, props, hooks, API data, nullable values, or type validation. |
| `code-review` | Mandatory after every storefront implementation/refactor and before reporting completion. |

## Non-negotiable rules

- **Documentation is mandatory:** before creating or updating any `*.md`, inspect the docs structure and canonical topic location; check for existing coverage; then read and follow [documentation standards](docs/governance/documentation-standards.md). Do not create duplicate docs. For updates, read the file, retain valid constraints, replace obsolete content, remove duplication, and keep it compact. Do not change Markdown for trivial code changes with no architecture, contract, business-rule, API, operational, security, edge-case, or maintainability-critical impact.
- Inspect the route, view/component, query hook/options and keys, service/data wrapper, callers, translations, responsive states, and relevant tests before changing behavior.
- Before adding or changing `src/lib/api/services`, verify the exact operation in `openapidoc.json`: method, path/query, body, auth, statuses, response/nullability, and units. Inspect backend route/schema/workflow when unclear; do not guess.
- Use the shared API client. Components MUST NOT construct backend URLs when a service exists. Services MUST NOT own React Query cache, UI feedback, translation, or navigation.
- Query hooks own keys, caching, retries, and invalidation. Keys belong only in `src/queries/keys.ts`; trace every affected client key and server cache tag after mutations.
- Keep Next.js routes server-first and thin. Place `"use client"` at the lowest interactive boundary; cookie/JWT helpers and authenticated orchestration remain server-only.
- New static UI text MUST use `src/lib/i18n/locales/fa/common.json`. Preserve Persian, `dir="rtl"`, logical alignment, long text, accessibility, and phone/desktop behavior, including the `md` transition where applicable.
- Persisted/API amounts are integer Rial (`irr`); display and user-entered top-up are Toman. Use centralized formatting and convert input only at the verified boundary.
- Frontend authentication/authorization guards are UX only; backend authentication, ownership, payment, order, wallet, and fulfillment state are authoritative.
- Keep online payment, wallet checkout, and wallet top-up completion/result logic independent.
- Blog content is server-rendered from `src/lib/strapi`; retain narrow published-only queries, one boundary mapper/media normalizer, safe no-HTML Markdown rendering, and server-only CMS/webhook secrets. See [blog system](docs/architecture/blog-system.md).
- Reuse existing components and structure. Do not add a new UI library—or form, state, or HTTP library—without explicit approval; do not migrate legacy code incidentally.

## Validation

Run `pnpm --filter @petshop/storefront lint` for frontend code and `build` when route/config/build behavior changes, then `git diff --check`. There is no storefront test or standalone typecheck script; build ignores TypeScript errors. Manually verify loading/error/empty states, accessibility, Persian/RTL, responsive behavior, and cache effects relevant to the change. Report checks that could not run.

Canonical guides: [API services](docs/data/api-services.md), [React Query](docs/data/data-fetching.md), [server/client boundaries](docs/platform/server-client-boundaries.md), [i18n/RTL](docs/ui/i18n-and-rtl.md), [money](docs/formatting/money.md), and [definition of done](docs/engineering/definition-of-done.md).

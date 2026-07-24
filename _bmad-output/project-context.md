---
project_name: 'pet-shop'
user_name: 'Sadegh'
date: '2026-07-24'
sections_completed: ['technology_stack', 'language_rules', 'framework_rules', 'validation', 'code_quality', 'development_workflow', 'critical_rules']
status: 'complete'
rule_count: 27
optimized_for_llm: true
---

# Project Context for AI Agents

## Repository and Stack

- Workspace layout is `apps/backend` (Medusa), `apps/storefront` (Next.js), and `apps/cms` (Strapi). `pnpm-workspace.yaml` includes `apps/**`; do not invent root-level `backend/`, `storefront/`, or `cms/` directories.
- Node: root and backend require `>=20`; CMS requires `>=20.0.0 <=24.x.x`. No exact Node version is pinned. pnpm is 10.11.1.
- Turborepo is used (`turbo.json`): root manifest is `^2.0.14`; `pnpm-lock.yaml` resolves 2.6.3.
- Storefront: Next.js 15.5.20; React/React DOM 19.2.7; TypeScript 6.0.3; Tailwind CSS 3.4.19; TanStack React Query 5.101.0; Axios 1.18.0; i18next 26.3.1; react-i18next 17.0.8; React Hook Form 7.80.0; Zod 4.2.0; Medusa JS SDK/types 2.16.0.
- Backend: Medusa v2 packages (including `@medusajs/medusa`, framework, CLI, and loyalty plugin) 2.16.0; React Query 5.64.2; Zod 4.2.0; Swagger UI Express 5.0.1; locked TypeScript 5.9.3 and React/React DOM 18.3.1.
- CMS: Strapi and its Cloud and Users & Permissions plugins 5.46.1; locked TypeScript 5.9.3 and React/React DOM 18.3.1.
- Storefront `next build` ignores TypeScript errors; it is not type validation.

## Critical Implementation Rules

### Boundaries, Types, and UI

- Read root `AGENTS.md`, then the relevant app guide and task index: `apps/backend/AGENTS.md` + `apps/backend/docs/README.md`, `apps/storefront/AGENTS.md` + `apps/storefront/docs/README.md`, or `apps/cms/AGENTS.md` + `apps/cms/docs/README.md`.
- Keep TypeScript strict; avoid `any`, narrow `unknown` errors, and preserve API nullability instead of casting away contract mismatches.
- Storefront aliases are rooted at `apps/storefront/src`; use aliases across layers and relative imports inside a feature. Query keys belong only in `apps/storefront/src/queries/keys.ts`; reusable query options belong in `*-options.ts`.
- Keep Next App Router routes server-first and thin; add `"use client"` at the lowest interactive boundary. Cookie/JWT helpers and authenticated orchestration remain server-only; Server-to-Client props must be serializable.
- Use existing shared API clients, services, components, query hooks, and cache/invalidation patterns. Components do not construct backend URLs; services do not own UI feedback, navigation, i18n, or React Query cache.
- New storefront copy belongs in `apps/storefront/src/lib/i18n/locales/fa/common.json`. Preserve Persian/RTL, logical layout, accessibility, long text, and responsive behavior, including the `md` transition.
- CMS schema, UID, relation, draft/publish, permission, media URL, and REST-shape changes are compatibility/security contracts; inspect consumers and use Strapi extension points.

### API Contract and OpenAPI — Mandatory

- Any backend endpoint addition/removal, path or HTTP-method change, authentication/ownership change, request/response schema, status, nullability, date, unit/currency, idempotency, or other API-contract change is incomplete until runtime validation/behavior, Swagger/OpenAPI, and `apps/storefront/openapidoc.json` agree.
- Before marking backend API work complete, verify Swagger/OpenAPI represents the implemented contract: exact path/method, parameters/body/content type, security, statuses/errors, response schema, required/optional/nullability fields, dates, and Rial units. For removals, verify the operation is absent and consumers have no stale reference.
- `apps/storefront/openapidoc.json` is a generated snapshot. With a running backend, regenerate it only via `pnpm --filter @petshop/backend dev` followed by `pnpm --filter @petshop/storefront fetch-openapi`; never hand-edit it.
- Before changing storefront API services or types, verify their contract against the current `apps/storefront/openapidoc.json`. Inspect backend route/schema/workflow when the generated contract is unclear; do not guess.

### Commerce, State, and Security

- Persisted/API monetary values are integer Rial with currency `irr`; frontend display and top-up input are Toman. Use centralized conversion only at verified display/input boundaries; never divide, round, or format raw values before financial comparisons or backend requests.
- Keep payment-gateway checkout, wallet checkout, and wallet top-up callbacks/completion logic independent. The backend is authoritative for authentication, ownership, payment, order, wallet, and fulfillment state; frontend guards are UX only.
- Preserve Medusa and loyalty workflows. Multi-step payment, wallet, callback, refund/cancellation, and cart-completion mutations must be atomic or compensatable and durably idempotent; never bypass workflows with direct state updates.
- Validate authentication, authorization/ownership, runtime input, callback transaction/verification values, and safe errors on the backend. Sanitize client callback URLs; do not expose server-only headers, cookies, secrets, or internal DTOs.
- Query hooks own caching, retries, and invalidation. Trace affected client keys and server cache tags after mutations; reuse server/client options and hydrate only after actual server prefetch.

### Change and Validation Discipline

- Inspect the relevant route/controller, schema/middleware, workflow/service/model, caller, persistence, generated contract, translations, responsive states, and tests before changing behavior.
- Make the smallest scoped change. Do not add dependencies, introduce a UI/form/state/HTTP library, or migrate legacy code without approval. Treat older `apps/storefront/src/modules` patterns and hardcoded legacy UI text as behavior to preserve, not templates.
- Before creating or changing Markdown, find its canonical topic through the relevant app documentation index; keep durable docs compact, canonical, and free of task-history narration.
- Run the narrowest relevant app check and `git diff --check`. Storefront: `pnpm --filter @petshop/storefront lint` (plus build for route/config/build changes); backend: applicable build/test/migration check; CMS: the applicable documented command. Report unavailable checks.

## Usage

- Agents: read this before implementation; when evidence conflicts or is missing, follow the nearest `AGENTS.md` and canonical guide rather than guessing.
- Maintainers: update only verified durable constraints when the repository changes.

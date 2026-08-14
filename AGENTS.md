# Agent operating guide

This pnpm 10 monorepo contains the Medusa backend, Next.js storefront, and a Strapi CMS. For storefront or backend work, read that app's `AGENTS.md` before editing.

## Required workflow

1. Inspect the relevant route, service/data wrapper, query hook, model/module, workflow, and caller before changing behavior.
2. Check `apps/storefront/openapidoc.json` before assuming an API path, method, auth mode, request, or response. Regenerate it only from a running backend with `pnpm --filter @petshop/storefront fetch-openapi`.
3. Preserve monetary units: persisted/API values are Rial (`irr`); UI display and user-entered top-up values are Toman. See [money rules](docs/money-and-currency.md).
4. Keep online payment, wallet checkout, and wallet top-up independent. Do not merge their callbacks or completion logic.
5. Make the smallest scoped change. Do not bypass Medusa workflows, React Query invalidation, server-only auth headers, RTL, or i18next.
6. Run the narrowest existing checks, then `git diff --check`. Record checks that cannot run.
7. Blog delivery uses Strapi only: map Strapi payloads once in the storefront server boundary, fetch published content only, render Markdown without raw HTML, and keep tokens/webhook secrets server-only. See `apps/storefront/docs/architecture/blog-system.md`.
8. For any server provisioning, deployment, deployment maintenance, or deployment review, read and enforce [deployment policy](docs/deployment/policy.md). UFW is externally managed and project tooling must not mutate it.
9. Production is a non-negotiable two-VPS topology: Infrastructure owns PostgreSQL, Redis, and MinIO; Application owns Medusa, Strapi, Storefront, Nginx, `backend-migration`, and the `minio/mc` client only. Normal Application deployment must never provision/reset Infrastructure services, rotate Infrastructure credentials, or create/reset Admin accounts. Use only the registered `categories` and `locations` production seeds when their explicit idempotent contract requires them.
10. Classify Backend database work before implementing it: schema/module changes use framework migrations; true release-specific data migrations alone belong in `apps/backend/src/migration-scripts/`; environment/bootstrap data (Store, Region, shipping, tax, locations, categories) belongs in `apps/backend/src/scripts/seeds/` and is explicit-only. Use `pnpm --filter @petshop/backend migration`, not raw `medusa db:migrate`, as the canonical migration command.

## Commands

- Install: `pnpm install`
- All dev scripts: `pnpm dev`
- All builds: `pnpm build`
- Start built workspaces through Turbo: `pnpm start`
- Root lint/test orchestration: `pnpm lint`, `pnpm test` (some workspaces lack these scripts; prefer app commands below)
- Storefront: `pnpm --filter @petshop/storefront dev`, `pnpm --filter @petshop/storefront start`, `pnpm --filter @petshop/storefront lint`, `pnpm --filter @petshop/storefront build`
- Backend: `pnpm --filter @petshop/backend dev`, `pnpm --filter @petshop/backend start`, `pnpm --filter @petshop/backend build`, `pnpm --filter @petshop/backend migration`, and the three test scripts in [testing strategy](docs/testing-strategy.md)
- Seeds: `pnpm --filter @petshop/backend seed`, `pnpm --filter @petshop/backend seed:locations`
- Production Medusa Backend seeds: inspect the registered mapping and idempotency contract, then use `./scripts/deploy/run-backend-seed.sh <name>` from the operator workstation. It executes compiled `.js` artifacts in the existing `backend-migration` image; do not rediscover host/source runtime alternatives or run unregistered seeds.
- CMS (when in scope): `pnpm --filter cms dev`, `pnpm --filter cms start`, `pnpm --filter cms build`, `pnpm --filter cms seed:example`

There is no typecheck script. Storefront build ignores TypeScript build errors (`next.config.js`), so lint/build is not equivalent to a dedicated typecheck. Root `backend:dev` and `storefront:dev` target nonexistent `@dtc/*` package names; root seed scripts correctly target `@petshop/backend`.

## References

[Documentation index](docs/README.md) · [storefront guide](apps/storefront/AGENTS.md) · [backend guide](apps/backend/AGENTS.md)

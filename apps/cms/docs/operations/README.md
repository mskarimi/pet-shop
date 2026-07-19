# CMS Operations

## Commands

| Purpose | Command |
| --- | --- |
| Development | `pnpm --filter cms dev` |
| Production build | `pnpm --filter cms build` |
| Start built CMS | `pnpm --filter cms start` |
| Example seed | `pnpm --filter cms seed:example` |
| Strapi console | `pnpm --filter cms console` |

Node requirement: `>=20.0.0 <=24.x.x`; use pnpm 10. No CMS lint, test, or standalone typecheck script exists. `build` and `git diff --check` are the available narrow checks for docs/config work.

## Environment

- Copy names from `.env.example`; keep values out of docs and source control.
- Required security material: `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY`.
- Runtime: `HOST`, `PORT`; database settings are documented in [database](../database/README.md).
- Production requires a persistent database and media strategy; local `public/uploads` is not sufficient for ephemeral/scaled deployment without a shared volume or provider.

## Verify

- Build succeeds for admin/runtime changes.
- Confirm target database connection, admin secrets, intended role permissions, and persistent media before deployment.
- Run the example seed only on an approved disposable/empty database; see [seed safety](../database/README.md).

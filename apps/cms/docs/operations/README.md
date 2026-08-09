# CMS Operations

## Commands

| Purpose | Command |
| --- | --- |
| Development | `pnpm --filter cms dev` |
| Production build | `pnpm --filter cms build` |
| Start built CMS | `pnpm --filter cms start` |
| Run pending database migrations | `pnpm --filter cms migrate` |
| Example seed | `pnpm --filter cms seed:example` |
| Strapi console | `pnpm --filter cms console` |

Node requirement: `>=20.0.0 <=24.x.x`; use pnpm 10. No CMS lint, test, or standalone typecheck script exists. `build` and `git diff --check` are the available narrow checks for docs/config work.

## Environment

- Copy names from `.env.example`; keep values out of docs and source control.
- Required security material: `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY`.
- Runtime: `HOST`, `PORT`; database settings are documented in [database](../database/README.md).
- Media: `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_STRAPI_BUCKET=pet-shop-strapi`, `MINIO_REGION=us-east-1`, and public delivery base `MINIO_STRAPI_FILE_URL=http://localhost:8000/media/content`. Keep credentials in ignored env files.

## MinIO policy

Configure public object reads outside application startup:

```sh
mc alias set pet-shop-minio http://localhost:9100 "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY"
mc anonymous set download pet-shop-minio/pet-shop-strapi
```

`download` permits anonymous GET/HEAD only. Application credentials still need bucket-scoped list/get/put/delete permissions. See [media](../media/README.md) for lifecycle and legacy-file rules.

## Verify

- Build succeeds for admin/runtime changes.
- Confirm target database connection, admin secrets, intended role permissions, provider initialization, Media Library upload/preview/API URL/replace/delete, and anonymous GET/HEAD before deployment. Verify anonymous write/delete fails and `public/uploads/` has no new assets.
- CMS startup runs the idempotent Public-role blog permission reconciliation before listening. It only adds missing Article/Category `find` and `findOne`; do not run the example seed for production permissions.
- Run `migrate` against a backed-up/safe target before deployment; it loads Strapi without listening, applies pending migrations, and synchronizes the schema. Run the example seed only on an approved disposable/empty database; see [seed safety](../database/README.md).
- Production container commands, remote dependency preflight, and the two-VPS boundary are canonical in the repository [deployment guide](../../../../docs/deployment/docker.md).

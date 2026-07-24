---
title: 'Replace application-local uploads with MinIO object storage'
type: 'chore'
created: '2026-07-24'
status: 'done'
review_loop_iteration: 0
baseline_commit: '17c06210af4e1b62e23f9ff05bc67fff34fcac7f'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/backend/AGENTS.md'
  - '{project-root}/apps/cms/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Medusa has no explicitly configured File Module, so it uses local storage; Strapi 5.46.1 uses its default local upload provider and writes runtime assets to `apps/cms/public/uploads`. Local files do not provide shared durable media or public object URLs.

**Approach:** Configure the version-matched official Medusa S3 File provider and official Strapi AWS S3 upload provider for the existing MinIO service, using separate buckets and environment-supplied credentials. Preserve existing artifacts and database URLs; authorize anonymous object reads with a manual least-privilege MinIO policy.

## Boundaries & Constraints

**Always:** Use `pet-shop-medusa` only for Medusa and `pet-shop-strapi` only for Strapi; endpoint `http://localhost:9100`, region `us-east-1`, path-style S3 requests, and public base URLs with the bucket path. Keep custom Medusa modules and the single File Module intact. Store credentials only in ignored local env files. Document only canonical media/operations guidance. Validate actual bucket behavior where local credentials/services permit it.

**Ask First:** Any database URL rewrite, object/file migration, local-file deletion, bucket creation/policy mutation by application startup, or storefront change beyond an unavoidable image configuration adjustment.

**Never:** Add a custom provider, duplicate/replace Medusa modules, hardcode credentials, make administration or anonymous writes public, alter application content schemas/API contracts, or modify existing local files automatically.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Medusa upload/delete | Admin submits a public file / deletes it | Object is in `pet-shop-medusa`; URL is `MINIO_FILE_URL/<key>`; delete removes that key | Provider initialization fails clearly if access-key credentials are absent |
| Strapi media lifecycle | Media Library uploads, replaces, reads, or deletes a file | Object/derivatives use `pet-shop-strapi`; API URLs and preview use `MINIO_STRAPI_FILE_URL`; delete removes objects | CSP permits MinIO media; invalid credentials/provider errors remain visible |
| Anonymous browser read | Browser GET or HEADs a returned object URL | Succeeds without credentials | PUT, POST, DELETE, and bucket administration remain denied |
| Existing local media | Existing files/records are present | They remain unchanged and legacy URLs continue only while their local host serves them | Migration is a separate, explicit operation |

</frozen-after-approval>

## Code Map

- `apps/backend/medusa-config.ts` -- Medusa 2.16.0 module registration; no current File Module entry.
- `apps/backend/.env.template` -- tracked backend environment contract.
- `apps/cms/config/plugins.ts` -- current empty plugin config/default local Upload provider.
- `apps/cms/config/middlewares.ts` -- Strapi CSP, which otherwise blocks external MinIO previews.
- `apps/cms/.env.example` -- tracked CMS environment contract.
- `apps/cms/docs/media/README.md` and `apps/cms/docs/operations/README.md` -- canonical CMS storage and runtime guidance.
- `pnpm-lock.yaml`, `apps/cms/package.json` -- workspace dependency manifest/lock.

## Tasks & Acceptance

**Execution:**
- [x] `apps/backend/medusa-config.ts` -- add one official `@medusajs/medusa/file` module with its `@medusajs/medusa/file-s3` provider, configured from the six `MINIO_*` backend variables and `forcePathStyle`.
- [x] `apps/backend/.env.template` -- declare endpoint, credentials, bucket, region, and public file-URL variables with non-secret placeholders.
- [x] `apps/cms/package.json`, `pnpm-lock.yaml` -- add only `@strapi/provider-upload-aws-s3@5.46.1` via the CMS workspace.
- [x] `apps/cms/config/plugins.ts`, `apps/cms/config/middlewares.ts`, `apps/cms/.env.example` -- configure the official v5 provider for MinIO/path style, public URL, lifecycle actions, and CSP media/image access to the local object endpoint.
- [x] `apps/cms/docs/media/README.md`, `apps/cms/docs/operations/README.md` -- replace local-provider guidance with concise MinIO ownership, environment, policy, legacy-file, and validation contracts.

**Acceptance Criteria:**
- Given valid MinIO credentials and the existing buckets, when each app starts, then its official provider initializes without altering unrelated modules/plugins.
- Given a new Medusa file, when uploaded then deleted, it is stored then removed in `pet-shop-medusa`, its returned URL resolves anonymously, and `apps/backend/static` is not written.
- Given a Strapi media lifecycle, when uploading, previewing/API-reading, replacing, and deleting, then its objects/derivatives use `pet-shop-strapi`, URLs resolve, and `public/uploads` receives no new files.
- Given the documented `mc anonymous set download` policy, when anonymous GET/HEAD is attempted it succeeds, and anonymous PUT/POST/DELETE fails.
- Given existing local artifacts and database records, when deployment completes, then none are deleted, copied, or rewritten. The checked local Strapi `files` table has zero records; the backend contains no File Module table. Any later legacy-URL migration is explicitly planned.
- Given the existing storefront config, when MinIO URLs use `http://localhost:9100`, then no storefront change is required because images are unoptimized and `http://localhost` is already allowed.

## Design Notes

Medusa 2.16.0 ships the compatible wrapper/provider through `@medusajs/medusa/file-s3`; do not add a second File Module or unnecessary manifest dependency. Strapi must add its official provider at exactly 5.46.1 and explicitly suppress its default object ACL so the bucket policy is the single public-read control. A MinIO `download` policy grants object GET/HEAD only; credentials need bucket-scoped list, get, put, and delete permissions. Medusa's official provider also sends `public-read` ACLs for public files, so its credential needs `s3:PutObjectAcl`; it does not grant anonymous write or administration. Configure policy manually, for example:

```sh
mc alias set pet-shop-minio http://localhost:9100 "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY"
mc anonymous set download pet-shop-minio/pet-shop-medusa
mc anonymous set download pet-shop-minio/pet-shop-strapi
```

## Risks & Compatibility

Missing/incorrect credentials, bucket policy, endpoint, or path-style configuration prevents upload or public reads; validating against the running MinIO service is therefore required. Strapi may create image derivatives in the new bucket, while existing local `/uploads/...` URLs are neither migrated nor rewritten; retain the local serving path until a separately approved migration is complete. MinIO CORS is not required for normal image GETs, but configure bucket CORS separately if browser media workflows show a cross-origin failure.

## Verification

**Commands:**
- `pnpm --filter @petshop/backend build` -- expected: Medusa config/provider compiles.
- `pnpm --filter cms build` -- expected: Strapi provider and admin compile.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks (with real local credentials):**
- Start each app; perform the upload/read/HEAD/delete lifecycle and inspect the configured bucket with `mc stat`/`mc ls`.
- Confirm anonymous GET/HEAD works but unauthenticated write/delete fails; verify `static/` and `public/uploads/` receive no new artifacts.
- Record unavailable service/credential-dependent checks instead of claiming them.

## Suggested Review Order

**Medusa file ownership**

- Registers one official File Module without touching custom commerce modules.
  [`medusa-config.ts:15`](../../apps/backend/medusa-config.ts#L15)

- Declares the backend’s isolated bucket and public object URL contract.
  [`.env.template:10`](../../apps/backend/.env.template#L10)

**Strapi provider and browser media**

- Pins the official provider exactly to the installed Strapi release.
  [`package.json:22`](../../apps/cms/package.json#L22)

- Uses path-style MinIO requests, a configured public base URL, and no object ACL.
  [`plugins.ts:3`](../../apps/cms/config/plugins.ts#L3)

- Derives the CSP media origin from the configured public URL.
  [`middlewares.ts:3`](../../apps/cms/config/middlewares.ts#L3)

**Operations and compatibility**

- Declares all CMS MinIO values without committing credentials.
  [`.env.example:10`](../../apps/cms/.env.example#L10)

- Records provider ownership, legacy-media constraints, and lifecycle validation.
  [`media/README.md:3`](../../apps/cms/docs/media/README.md#L3)

- Keeps MinIO policy application manual and least-privilege.
  [`operations/README.md:22`](../../apps/cms/docs/operations/README.md#L22)

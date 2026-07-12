# OpenAPI and Swagger

The mandatory API workflow, review checklists, and definition of done are in the [backend API Swagger/OpenAPI policy](api-swagger-policy.md).

`src/api/openapi.ts` scans installed Medusa core routes, loyalty-plugin routes, and `src/api`, then enriches known project operations with schemas/security/descriptions. It is a development aid, not a substitute for reading handlers where schemas are generic.

- JSON: `GET /api-docs`
- UI: `/swagger`
- Enabled when `NODE_ENV` is development/local/test or `ENABLE_API_DOCS=true`; otherwise JSON returns 404 and Swagger middleware is absent.
- Checked-in snapshot: `apps/storefront/openapidoc.json`
- Refresh while backend runs: `pnpm --filter @petshop/storefront fetch-openapi`

When adding/changing a route, update its validator/middleware and the custom schema/operation mapping in `openapi.ts` where necessary, refresh the snapshot, and compare path/method/auth/request/response. Generated path parameter names reflect filesystem names, so custom `{cart_id}` and core `{id}` are intentionally different.

Needs verification: generation scans installed package build output, so dependency/build layout changes can affect the snapshot independently of application route changes.

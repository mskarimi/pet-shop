# Auth and Permissions

- Strapi admin authentication uses `ADMIN_JWT_SECRET`; admin/API/transfer/encryption secrets are configured in `config/admin.ts` and must remain environment-only.
- `@strapi/plugin-users-permissions` is installed. No custom policy exists; Article has one intentionally public, bodyless view-increment route.
- Production bootstrap reconciles only Public-role Article/Category `find` and `findOne`, Home/Shipping/Return Page `find`, and FAQ `find`; it creates a missing approved action serially and otherwise leaves the role unchanged. The example seed remains disposable-only sample-data tooling; it also grants Global/About reads and is not a permission synchronizer.
- Public access is a content-delivery decision. Apply least privilege; review role permissions when adding a type/endpoint or exposing drafts, relations, media, or user data.
- Do not infer upload permissions or API-token access from the seeded content permissions. Verify the role/API-token configuration in the target environment.

## Blog least privilege

- Enable only Article/Category `find` and `findOne` for the public role. Strapi's draft/publish behavior must return published articles only; verify this with a draft and an unpublished entry after deployment.
- Keep Author public routes disabled. Article relation population is limited to public `name`/`avatar`; `email` is schema-private and must never be selected by a consumer.
- Public roles never receive article/category/author write actions, upload actions, API tokens, preview credentials, or admin-user data. `POST /articles/:documentId/view` is bodyless and requires a server-only shared secret, so it is usable only through the storefront proxy; it atomically changes only a published counter. Keep every token and this secret outside browser environment variables.
- The reconciler never replaces the Public role or removes legacy permissions. Review and revoke any legacy Author or unrelated public permissions manually.

## Site CMS least privilege

- Public reads are only `home-page.find`, `shipping-page.find`, `return-page.find`, and `faq.find`, plus the existing Article/Category reads. Single types do not need `findOne`; FAQ has no standalone storefront route and does not get `findOne`.
- Strapi draft/publish must exclude drafts from every public response and populated relation. Verify a published Home Page with a linked unpublished FAQ returns no FAQ content before production rollout.
- Never grant Site CMS public write/delete, upload, token, preview, or raw-payload access. The reconciler is additive; manually review/revoke pre-existing broader actions.

Update this file for role, policy, sensitive-route, token, or authentication changes.

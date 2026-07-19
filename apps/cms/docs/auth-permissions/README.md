# Auth and Permissions

- Strapi admin authentication uses `ADMIN_JWT_SECRET`; admin/API/transfer/encryption secrets are configured in `config/admin.ts` and must remain environment-only.
- `@strapi/plugin-users-permissions` is installed. No custom policy or route-level override exists in source.
- `seed:example` grants the **public** role `find` and `findOne` for article, author, category, global, and about. It creates these permissions only on its first run; do not treat the seed as a general permission synchronizer.
- Public access is a content-delivery decision. Apply least privilege; review role permissions when adding a type/endpoint or exposing drafts, relations, media, or user data.
- Do not infer upload permissions or API-token access from the seeded content permissions. Verify the role/API-token configuration in the target environment.

Update this file for role, policy, sensitive-route, token, or authentication changes.

# Agent task workflow

For backend API contract changes, the [backend API Swagger/OpenAPI policy](../apps/backend/docs/api/swagger-openapi.md) is part of the definition of done.

1. Read the nearest `AGENTS.md` and inspect `git status`; preserve unrelated user changes.
2. Trace from UI/route to query hook, data/service wrapper, API contract, backend middleware/route, workflow/module, and persisted model.
3. Write down the authoritative state and side effects. For money, identify whether each boundary is Rial or Toman.
4. Compare the intended API path and shape with `apps/storefront/openapidoc.json`; inspect implementation when the generated schema is generic.
5. Make a minimal change in the existing layer. Do not duplicate query keys, money conversion, auth header logic, workflow effects, or translations.
6. Update Persian `common.json` for user-visible text and preserve `dir="rtl"`/logical alignment conventions.
7. Validate the narrow scope, then app lint/build as applicable and `git diff --check`. Re-check Markdown paths if documentation changed.
8. Report commands run, failures, API-contract changes, migrations/seeds required, and `Needs verification` items.

For checkout/payment/wallet/cancellation/shipping work, read every linked flow document rather than assuming one flow's completion behavior applies to another.

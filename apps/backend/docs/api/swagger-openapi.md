# Swagger/OpenAPI

Any backend API contract change is incomplete until runtime validation, Swagger/OpenAPI, and the generated `apps/storefront/openapidoc.json` agree. This includes new/removed routes and changes to methods, parameters, bodies, auth/ownership, validation, status/error behavior, response shape/nullability, dates, money units, or idempotency semantics.

## Sources of truth

1. Backend route and runtime validation.
2. Domain workflow/service behavior and actual serialization.
3. `apps/backend/src/api/openapi.ts` plus recovered middleware metadata.
4. Generated `apps/storefront/openapidoc.json`.
5. Frontend assumptions.

Frontend code is NEVER the backend contract source of truth. Resolve runtime/Swagger disagreement; do not document a guess or hide uncertainty with a generic schema.

## Repository setup

- `src/api/openapi.ts` builds OpenAPI 3.0.3 from installed Medusa core, loyalty-plugin, and project routes, then applies manual operation/component mappings.
- `src/api/middlewares.ts` registers auth/body validation and Swagger UI; `src/api/api-docs/route.ts` serves JSON.
- Development/local/test, or `ENABLE_API_DOCS=true`, exposes `/swagger` and `/api-docs`; production does not by default.
- `apps/storefront/scripts/fetch-openapi.js` fetches `http://localhost:9000/api-docs` into the tracked snapshot. MUST NOT edit the generated JSON manually.
- Dependency build layout can change scanned output. Generated operations may lack `operationId` or detailed core schemas; manually inspect surprising output.

## Contract requirements

| Area | MUST document and verify |
| --- | --- |
| Route | scope, exact path/method, path/query/header parameters, encoding, pagination/filter/sort |
| Request | content type, exact nested schema, required/optional/nullable fields, constraints, enums, defaults |
| Security | public/customer/Admin, cookie/session/bearer/API key/publishable key, callback status, ownership rules |
| Response | exact status, wrapper/collection/pagination, fields, enums, nullability, empty response, material errors |
| Behavior | validation conflicts, retry/duplicate/idempotency behavior, invalid state, insufficient balance |
| Values | integer Rial (`irr`) units and actual date/date-time/nullability |

`200`, `201`, `202`, and `204` are not interchangeable; `204` MUST NOT describe JSON. Public callbacks validate transaction and verification values themselves. Frontend route protection is not backend authorization. Never expose stack traces, secrets, or internal DTOs as public response schemas.

## Required workflow

1. Before coding, inspect the route, middleware/auth, Zod/query parsing, response construction, workflow/service output, errors, `src/api/openapi.ts`, and existing snapshot operation.
2. Change runtime behavior and validation together with parameters/body, security, responses, statuses, and component schemas.
3. Start the backend and regenerate:

   ```sh
   pnpm --filter @petshop/backend dev
   pnpm --filter @petshop/storefront fetch-openapi
   ```

4. In `apps/storefront/openapidoc.json`, manually verify method/path, parameters, body/content type, security, statuses, schemas, required/optional/nullability, dates, and units. For removal, verify absence and no stale reference.
5. Inspect `/swagger` and `/api-docs`, compare the generated diff with runtime behavior, review storefront consumers under `src/lib/api/services` and `src/queries`, run the narrowest backend HTTP/test checks, and run `git diff --check`.

Commit snapshot changes caused by the API contract. Regeneration does not update frontend services or types. For backend-only scope, report frontend impact without silently expanding the task.

## Change checklist

- [ ] Runtime schema, handler behavior, Swagger operation/components, and snapshot agree.
- [ ] Authentication plus actor ownership and publishable-key behavior are explicit.
- [ ] Requests, responses, material errors, nullability, dates, and Rial units are exact.
- [ ] Retry/idempotency and backward compatibility are classified.
- [ ] Snapshot was regenerated from a running backend and the changed operation manually inspected.
- [ ] Frontend services, types, hooks, forms, and invalidation impact were searched.
- [ ] Validation commands and unavailable checks are reported.

## Avoid

- Hand-editing `openapidoc.json`, inventing defaults/examples, vague `object`/`any` schemas, or documenting only success.
- Marking protected routes public or public callbacks protected.
- Assuming installed Medusa types, internal service DTOs, or frontend fields equal the public contract.
- Claiming standalone OpenAPI validation: no verified validator command exists.

See [API conventions](../../../../docs/api-conventions.md), [money](../../../../docs/money-and-currency.md), and [backend testing](../engineering/testing.md).

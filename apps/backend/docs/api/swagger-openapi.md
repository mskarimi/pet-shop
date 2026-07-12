# Backend API Swagger/OpenAPI policy

## Non-negotiable rule

> **Canonical — Any backend change that creates, changes, or removes an API contract is incomplete until the corresponding Swagger/OpenAPI definition has been updated and verified in `apps/storefront/openapidoc.json`.**

This applies even when runtime works, no frontend consumes the endpoint, or it is internal, temporary, a mock, or a callback. A one-field, validation-only, authentication-only, or status-only change is still a contract change. Swagger synchronization is part of the backend definition of done.

## Verified repository implementation

- **Canonical:** `apps/backend/src/api/openapi.ts` builds OpenAPI 3.0.3 by scanning installed Medusa core routes, the built `@medusajs/loyalty-plugin` API, and `apps/backend/src/api`. It discovers paths/methods, instruments middleware to recover Zod/auth metadata, and applies selected manual operation/component mappings.
- **Canonical:** `apps/backend/src/api/middlewares.ts` registers auth/body validation and Swagger UI at `/swagger`; `apps/backend/src/api/api-docs/route.ts` serves `GET /api-docs`.
- **Canonical:** docs are enabled for `NODE_ENV=development|local|test` or `ENABLE_API_DOCS=true`; otherwise JSON returns 404 and UI middleware is absent.
- **Canonical:** local request validators are normally route-adjacent Zod schemas registered with `validateAndTransformBody`. Security schemes cover customer bearer/session, Admin bearer/API-key/session, and Store publishable API keys.
- **Canonical:** the tracked generated snapshot is `apps/storefront/openapidoc.json`. `apps/storefront/scripts/fetch-openapi.js` fetches `http://localhost:9000/api-docs` and overwrites it.
- **Common:** operations without manual enrichment get generated tags/summary, discovered parameters/security, and generic responses. The generator currently emits no `operationId`.
- **Needs verification:** installed dependency build layouts can change scanned output independently of application edits.
- **Needs verification:** no standalone OpenAPI validation or Markdown lint command exists in inspected package scripts.
- **Needs verification:** no runtime import of the snapshot was found; confirm external CI/code-generation consumers before relocating it.

This document owns both the technical setup and the mandatory workflow and review policy.

Generated filesystem path parameters preserve their route names: project routes may use descriptive names such as `{cart_id}`, while Medusa core routes commonly use `{id}`. Do not normalize one to the other without changing and verifying the actual contract.

## Scope of API contract changes

### Route changes

- New, removed, renamed, or moved route; changed HTTP method.
- Changed path parameter or public/Store/Admin/private scope.

### Request changes

- Added, removed, renamed, or retyped body field or nested shape.
- Changed required/optional state, nullability, enum, constraint, default, or validation.
- Changed query parameter, encoding, pagination, filtering, sorting, header, or content type.

### Authentication and authorization changes

- Authentication added/removed or security scheme changed.
- Customer/Admin, bearer/session, API-key, publishable-key, ownership, or actor rule changed.
- Callback changed between public and protected.

### Response changes

- Wrapper, collection, resource field, type, name, enum, nullability, or optionality changed.
- Status, empty response, pagination metadata, error body, date format, or monetary unit changed.

### Behavioral contract changes

- Idempotency, retry, callback, or duplicate-request behavior changed.
- Business-validation, insufficient-balance, conflict, or invalid-state error introduced/changed.

## Source-of-truth hierarchy

1. Actual backend route and runtime validation schema.
2. Domain/workflow/service behavior.
3. Swagger definition in `apps/backend/src/api/openapi.ts` and recovered middleware metadata.
4. Generated `apps/storefront/openapidoc.json`.
5. Frontend service assumptions.

Swagger must represent backend behavior. Frontend code is not the backend source of truth, and the snapshot must not remain stale. If behavior is unclear, trace validation and workflow/service/serializer output before documenting. Runtime/Swagger disagreement leaves the task incomplete.

## Required API change workflow

### Before coding

1. Classify whether the task changes the contract.
2. Locate the route and handler.
3. Locate request validation/query parsing and middleware auth.
4. Locate response types, wrappers/serializers, workflow/service output, and errors.
5. Locate manual operation/components in `apps/backend/src/api/openapi.ts`.
6. Search the path in `apps/storefront/openapidoc.json`.
7. Record auth, statuses, units, required fields, and nullability.

### During implementation

1. Change behavior and validation.
2. Update request parameters/body/content type.
3. Update response schemas/wrappers.
4. Update security metadata.
5. Update success/error statuses and schemas.
6. Update examples only where the repository maintains canonical examples.
7. Keep behavior and documentation in the same change.

### After implementation

1. Start docs and regenerate using the verified commands below.
2. Verify path/method in the snapshot.
3. Verify parameters, body, content type, and fields.
4. Verify required/optional/nullability and enums.
5. Verify authentication and authorization description.
6. Verify success/error codes and schemas.
7. Verify money units and date formats.
8. Compare against runtime behavior and inspect Swagger UI.
9. Run relevant API tests and `git diff --check`.

## New endpoint checklist

- [ ] Path, method, scope, tag, and summary/description documented.
- [ ] Auth, ownership, and publishable-key behavior documented.
- [ ] Path/query/header parameters and body/content type documented.
- [ ] Response schemas, success codes, and material error codes documented.
- [ ] Required/optional/nullability, nested fields, and enums documented.
- [ ] Money units/currency and date formats documented.
- [ ] Canonical examples added only if maintained.
- [ ] Snapshot refreshed; endpoint appears in Swagger UI and snapshot.
- [ ] Frontend impact reviewed.

## Existing endpoint change checklist

- [ ] Old contract and changed fields identified; compatibility classified.
- [ ] Swagger updated; removed fields removed, renames propagated, supported deprecations marked.
- [ ] New required fields, statuses, auth, and errors documented.
- [ ] Snapshot regenerated and manually verified.
- [ ] Frontend services/types/hooks/forms and tests reviewed.

## Endpoint removal checklist

- [ ] Route and Swagger entry removed.
- [ ] Unreferenced schemas/operation references removed where appropriate.
- [ ] Snapshot regenerated and absence verified.
- [ ] Frontend usage searched; tests updated/removed.
- [ ] Replacement/deprecation documented where applicable.

## Request schema rules

Runtime validation and Swagger must agree on required, optional, nullable, enum, primitive/array/object and nested types, constraints, query encoding, and content type. Never invent defaults or examples.

Prohibited: documenting rejected fields; accepting fields Swagger omits; reversing required/optional state; vague `object` where a concrete public schema exists; `any`-like schemas hiding uncertainty; or presenting internal DTOs as public requests.

## Response schema rules

Trace route and workflow/service output. Document the actual wrapper, exact resource/collection and pagination shape, nullability/optionality, empty/status-specific responses, errors, dates, and money.

- `200`, `201`, `202`, and `204` are not interchangeable.
- `204 No Content` must not document JSON.
- Success and error responses are separate contracts.
- Optional runtime fields must not appear guaranteed.
- Internal service/model types are not automatically public response types.

## Authentication and security

Document public, customer, Admin, publishable-key, cookie/session, bearer, callback, and ownership behavior. Middleware and OpenAPI `security` must agree. A protected route documented public—or a public callback documented protected—is wrong. Frontend protection is not backend authorization. Describe handler ownership checks even when they have no separate security scheme.

## Monetary and date contracts

### Monetary values

- Backend persisted/API monetary values are integer Rial (`irr`) unless the exact endpoint proves otherwise; storefront display/user-entered top-up is Toman. Follow [money rules](../../../../docs/money-and-currency.md).
- Swagger must not imply Toman for Rial values.
- Custom financial request/response units must be explicit.
- Wallet, payment, refund, top-up, cancellation, and order contracts require unit verification.

### Dates

- Document actual representation and use `format: date-time` when applicable.
- Document nullable timestamps; do not invent timezone guarantees.
- Capture, authorization, payment, cancellation, processing, and refund timestamps must match runtime.

## Error documentation

Document material validation, authentication, authorization, not-found, conflict/idempotency, insufficient-balance, invalid-state, and safely exposed internal errors. Do not expose stack traces/secrets, document success only, or return undocumented bodies. Use one generic schema only where actual errors follow that verified convention.

## Swagger generation and verification

```sh
# Start backend; development enables docs.
pnpm --filter @petshop/backend dev

# With backend running, fetch /api-docs and overwrite the tracked snapshot.
pnpm --filter @petshop/storefront fetch-openapi

# Available backend suites; run the narrowest relevant suite(s).
pnpm --filter @petshop/backend test:unit
pnpm --filter @petshop/backend test:integration:modules
pnpm --filter @petshop/backend test:integration:http

git diff --check
```

Inspect `http://localhost:9000/swagger` and `http://localhost:9000/api-docs`. Generation runs on each `/api-docs` request; the fetch script writes the snapshot. Commit the snapshot whenever API regeneration changes it. Do not edit it manually: fix route/validator/middleware or `openapi.ts`, then regenerate.

- **Needs verification:** there is no dedicated standalone OpenAPI validator command; use successful JSON generation, manual inspection, UI inspection, and relevant HTTP tests.
- **Needs verification:** no Markdown lint script was found; do not claim it ran.

## `openapidoc.json` policy

`apps/storefront/openapidoc.json` is generated, git-tracked, and the checked-in frontend-facing contract snapshot. Regenerate it for every contract change and commit changes. Direct editing is prohibited because fetching overwrites it. Swagger synchronization does not update frontend code.

> **Canonical — A backend API task is not complete until the changed endpoint has been searched and manually verified inside `apps/storefront/openapidoc.json`.**

Verify path, method, parameters, body/content type, authentication, response codes/schema, required fields, nullability, and units. For removals, verify absence and no stale component references.

## Frontend impact

Search `apps/storefront/src/lib/api/services` plus React Query hooks, types, forms, schemas, query invalidation, and UI assumptions. `apps/storefront/src/lib/api/services/wallet/index.ts` is a verified consumer of wallet/loyalty routes. Regeneration does not update frontend code. For backend-only scope, report affected frontend files/follow-up without silently expanding scope.

## Backward compatibility

Classify each change **non-breaking**, **potentially breaking**, **breaking**, or **needs verification**. Consider required additions, removals/renames, enum narrowing, type/nullability, status/wrapper, pagination, and auth changes. Optional additive fields are usually non-breaking but may affect strict clients. Explicitly report breaking/potentially breaking changes. No repository versioning strategy was verified; do not invent one.

## Contract mismatches requiring resolution

1. Do not guess.
2. Inspect route and middleware.
3. Inspect validation.
4. Inspect workflow/service output and errors.
5. Identify runtime behavior.
6. Update the incorrect layer.
7. Regenerate documentation.
8. Verify frontend impact.

Do not leave mismatches undocumented. If resolution is outside scope, label it **Needs verification**, report evidence/risk, and leave the relevant definition-of-done item unchecked.

## Investigation findings and common mistakes

- **Legacy:** generic scanned Medusa operations may omit concrete response schemas because no local official core response bundle exists. Do not invent/copy them.
- **Legacy:** `GET /store/wallet/top-ups` shares mapping with the single-record route and advertises `403`/`404` not explicitly produced by its list handler. **Should not be copied.**
- **Legacy:** generated operations often use `GET /...` summaries and omit `operationId`; new custom operations still need meaningful summaries.
- **Needs verification:** `/payment/gateways/jibimo/callback` marks `mock_status` required although the handler initially accepts absence and delegates verification. Confirm effective runtime behavior before copying/changing it.
- **Repository issue:** route/validation changes without manual operation/component updates can leave generic or stale output.
- **Repository issue:** manual snapshot edits are overwritten and hide source mismatches.
- **General recommendation:** update wrappers, auth, errors, nullability, frontend types, and snapshot together; remove stale fields/schemas.
- **Should not be copied:** metadata from a similar route, a JSON body for `204`, `200` for actual `201`, Toman examples for Rial APIs, or internal service types as public responses.

## Definition of done

- [ ] Implementation and validation complete.
- [ ] Authentication/authorization/ownership correct.
- [ ] Swagger metadata and request/response schemas updated.
- [ ] Success/error codes and bodies correct.
- [ ] Required/optional/nullability and enums correct.
- [ ] Units/currency and date formats correct.
- [ ] Snapshot regenerated/refreshed and endpoint manually verified.
- [ ] Swagger UI correct; runtime matches documentation.
- [ ] Relevant tests pass.
- [ ] Frontend impact reviewed.
- [ ] Documentation links valid.
- [ ] `git diff --check` passes.

Every unchecked item must be reported. Runtime correctness alone does not complete an API task.

## API contract completion report

```md
## API contract impact

- Endpoint:
- Method:
- Change type:
- Breaking classification:

## Swagger/OpenAPI changes

- Request schema:
- Response schema:
- Authentication:
- Status codes:
- Error responses:

## openapidoc.json verification

- Path verified:
- Method verified:
- Parameters verified:
- Body verified:
- Responses verified:
- Units verified:

## Frontend impact

- Services affected:
- Hooks/types affected:
- Follow-up required:

## Validation

- Commands:
- Results:
- Remaining risks:
```

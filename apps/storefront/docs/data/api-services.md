# API services

`src/lib/api/services` is the canonical frontend boundary for backend endpoints. Services construct contract-valid requests with the shared Axios client and return typed response bodies. They MUST NOT own React Query keys/cache/invalidation, UI state, feedback, translation, navigation, or backend business rules.

## Required contract check

Before adding or changing a service, inspect the exact operation in `apps/storefront/openapidoc.json`. Verify:

- method, path parameters, query encoding, and body/content type;
- authentication, credentials, publishable-key requirements, and ownership expectations;
- every success status and material error status;
- wrapper, pagination, enums, optionality, nullability, dates, and monetary units.

If the snapshot is missing, generic, or inconsistent, inspect the backend route, middleware/Zod schema, workflow/service, and response construction. Do not guess, cast away a mismatch, or regenerate the snapshot during ordinary frontend work. Backend contract changes follow the [Swagger/OpenAPI policy](../../../backend/docs/api/swagger-openapi.md).

## Placement and shape

| Concern | Owner |
| --- | --- |
| Endpoint path and request/response types | `src/lib/api/services/<domain>.ts` |
| Base URL, shared headers, credentials, errors | `src/lib/api/client.ts` via `@lib/api` |
| Query keys, retries, pagination, cache updates | `src/queries` |
| Form/view models and feedback | Owning feature |
| Server cookie/JWT headers and cache tags | `src/lib/data` |

- Group services by backend resource/domain, not page. Match the neighboring flat file or the existing `wallet/index.ts` exception.
- Export named `<domain>Service` objects with verb methods. Use `apiGet`, `apiPost`, `apiPatch`, or `apiDelete`; return their decoded body without catching or fabricating fallback success.
- Put required IDs first, then body/params, then optional `ApiRequestOptions`. A parameter object is allowed when it makes evolving path/query/body boundaries clearer.
- Encode every dynamic path segment with `encodeURIComponent`; raw interpolation in older services is **Legacy — Should not be copied**.
- Use `config.params`, not hand-built query strings. Nested-object serialization and the first `204` response remain **Needs verification**.
- Keep request/body fields and response wrappers exact. Preserve `?` versus `T | null`; do not assume `Partial<Entity>`, `200` JSON, or a common wrapper.
- Reuse Medusa `HttpTypes` only after the checked-in contract agrees. Keep custom endpoint types beside their service; keep UI/form types in the feature.
- Treat untrusted disagreement as `unknown` and resolve it. MUST NOT use `any`, broad records, double casts, or guessed fields to hide contract uncertainty.

## Transport, auth, errors, and units

`src/lib/api/client.ts` owns the backend URL, 10-second timeout, credentials, `x-medusa-locale: fa`, optional publishable key, array serialization, and `ApiError` normalization. The Medusa SDK in `src/lib/config.ts` remains active in older server data code; match the existing owner and never introduce a third client.

The HTTP-only `_medusa_jwt` cookie is server-only. Authenticated server wrappers obtain bearer headers through `getStoreRequestHeaders`; browser services MUST NOT read cookies or construct that header. Frontend access control is UX only; backend authentication, authorization, and ownership are authoritative.

Services propagate normalized errors. They MUST NOT toast, translate, navigate, log sensitive details, or manage retries. Keep date-time strings raw. Persisted/API amounts remain integer Rial (`irr`); display and top-up input normalization happen outside services under the [money rules](../formatting/money.md).

## Procedure

1. Find the owning domain service and inspect its callers and query hooks.
2. Verify the complete OpenAPI contract and backend behavior when unclear.
3. Add focused types and implement through the shared client.
4. Update React Query separately, tracing every affected key and server tag.
5. Run the checks in [testing](../quality/testing.md) and `git diff --check`.

## Review checklist

- [ ] Exact method/path, encoded parameters, queries, body, auth, statuses, wrapper, nullability, dates, and Rial units match.
- [ ] Shared client and accurate existing types are reused; errors propagate.
- [ ] No cache, UI, translation, navigation, money formatting, or business logic entered the service.
- [ ] All callers, mutation invalidations, and server cache effects were reviewed.

## Known mismatches

- Cancellation frontend types omit/narrow fields present in `CancelOrderToWalletResponse`; verify workflow output before production-code alignment.
- Some generated Medusa core operations omit detailed body/query schemas; compare installed Medusa types and runtime docs before changing them.
- Wallet top-up types are more permissive than local routes/OpenAPI; narrow only after checking consumers.

See [API integration](api-integration.md), [React Query](data-fetching.md), and [error handling](error-handling.md).

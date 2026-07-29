# API integration

`src/lib/api/client.ts` is the canonical manual HTTP client. Axios resolves to `/api/commerce` in browsers and validated `MEDUSA_INTERNAL_URL` on the server; it retains its 10-second timeout, credentials, array-aware query serialization, `x-medusa-locale: fa`, optional publishable key, and `normalizeApiError`. Typed `apiGet/Post/Patch/Delete` return response bodies. Domain endpoint paths and request/response types belong in `src/lib/api/services`.

The Medusa SDK in `src/lib/config.ts` is also active, especially in older `src/lib/data` operations. Match the existing owner; do not introduce a third client. Authenticated server calls obtain `Authorization: Bearer ...` from the HTTP-only `_medusa_jwt` cookie through `getStoreRequestHeaders`. Browser Axios sends credentials but cannot read the cookie.

See [service routing](../platform/service-routing.md) for namespace, development rewrite, production edge, and media rules.

## Mandatory API checklist

1. Inspect `openapidoc.json` for exact path, method, auth, body, response, units, and nullability.
2. Inspect the existing frontend service.
3. Inspect its query hook/options and all callers.
4. Inspect the backend route/schema/workflow when behavior is unclear.
5. Confirm units and nullability.
6. Update explicit service/domain types or trusted `@medusajs/types` uses.
7. Preserve normalized and localized error handling.
8. Update every affected query and server cache tag.
9. Regenerate OpenAPI only in a backend/API-contract task from a running backend with `pnpm --filter @petshop/storefront fetch-openapi`.

The checked-in contract is OpenAPI 3.0.3, Medusa API 2.16.0, and contains the verified cart, customer, order, wallet, location, product, payment collection/provider, and payment-result paths used by services. Generated Medusa types may be trusted for core endpoints only where the contract matches; custom wallet/payment/cancellation types are manually maintained.

No upload/download service pattern was found. Request cancellation is possible through Axios config; no global cancellation or custom retry exists. `Should not be copied`: ad hoc Axios instances, direct `fetch` or URL strings in components, guessed fields, `any` for a mismatch, raw stack/error detail in UI, or Rial/Toman conversion inside an entity service.

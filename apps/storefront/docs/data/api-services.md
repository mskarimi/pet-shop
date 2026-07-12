# API services

Files under `src/lib/api/services` are the frontend boundary for backend API operations. They construct requests, pass contract-valid path/query/body values to the shared client, and return typed API data to React Query hooks, server data wrappers, or another approved consumer.

They do not own query keys, cache policy or invalidation, toasts, translations, navigation, component/UI state, rendering, backend business decisions, guessed response fields, or silent coercion of invalid responses. See [API integration](api-integration.md), [data fetching](data-fetching.md), [error handling](error-handling.md), [money](../formatting/money.md), [dates and time](../formatting/dates-and-time.md), [folder structure](../structure/folder-structure.md), [patterns](../patterns/overview.md), and [testing](../quality/testing.md).

## Mandatory OpenAPI-first workflow

> Before adding, changing, or using an API service function, inspect the related endpoint in `openapidoc.json`.

The verified contract path is `apps/storefront/openapidoc.json`, relative to the repository root. It is OpenAPI 3.0.3 and represents endpoints under `paths`, reusable definitions under `components.schemas`, per-operation parameters/request bodies/responses, and `components.securitySchemes`. Most operations currently have no `operationId`; search by exact path, not by an invented operation name.

For every call:

1. Search `openapidoc.json` for the exact route or operation.
2. Verify the HTTP method.
3. Verify every path parameter and its name/type.
4. Verify query parameter names, types, arrays, filters, sorting, limit, and offset.
5. Verify the request body, required properties, enum values, and whether omitted and `null` differ.
6. Verify operation-level authentication and publishable-key requirements.
7. Verify every success status, including `201` and `204`.
8. Resolve the success response schema and wrapper.
9. Verify required, optional, and nullable fields.
10. Verify documented error status codes and error schemas.
11. Verify monetary units and date/date-time formats.
12. If the document is incomplete, ambiguous, or conflicts with code, inspect the actual backend route, validator/schema, workflow, and response construction.
13. Only then implement or update the service and its types.

Do not create a call from memory, copy a similar call and change only its URL, infer fields from UI use, use `any` because the contract was not inspected, assume all Medusa endpoints have one wrapper or success status, or treat optional/nullable fields as always present. Do not regenerate the file during ordinary frontend work. Contract regeneration requires a running backend and `pnpm --filter @petshop/storefront fetch-openapi`.

When OpenAPI, a service/type/hook, and backend implementation disagree, do not guess or hide the conflict with a cast. Record it under **Contract mismatches requiring verification**, identify the observed sources, and resolve the source of truth with the backend owner before changing behavior.

## Canonical structure and ownership

The actual structure is:

```txt
src/lib/api/
├── client.ts                  # Axios instance and typed verb helpers
├── config.ts                  # base URL, timeout, locale, publishable key
├── errors.ts                  # ApiError and Axios error normalization
├── index.ts                   # public exports for the three files above
└── services/
    ├── carts.ts
    ├── categories.ts
    ├── customers.ts
    ├── fulfillment.ts
    ├── index.ts               # barrel for flat service files
    ├── locations.ts
    ├── orders.ts
    ├── payment.ts
    ├── products.ts
    ├── regions.ts
    ├── variants.ts
    └── wallet/
        └── index.ts
```

`Canonical`: service files are grouped by backend domain/resource family, not page or component. Flat domain filenames are lowercase plural nouns. `wallet/index.ts` is an existing directory-style **Acceptable variation**, but should not establish a new naming convention by itself. Service modules use named exports, principally `<domain>Service` objects whose methods use verbs such as `list`, `retrieve`, `update`, `complete`, `initiateTopUp`, or `calculateShippingOption`. Types use PascalCase domain names plus `Params`, `Body`/`Input`, or `Response`.

`services/index.ts` re-exports the flat modules. Most consumers nevertheless import the exact module path. The wallet service is not in that barrel. Follow the neighboring domain's import/export pattern; do not add or bypass a barrel solely for aesthetics. There are no default service exports.

Create a new service file when the endpoint introduces a backend domain, an existing file would become unrelated or too broad, or several related endpoints share domain types/semantics. Add to an existing file when it operates on the same resource family and shares its types. A new page, component, HTTP method, or long function name is not a reason for a new service.

## Canonical service function shape

`Canonical`: import `apiGet`, `apiPost`, `apiPatch`, or `apiDelete` and `ApiRequestOptions` from `@lib/api`; type the response and body generics; return the helper result without catching it. Existing methods commonly use positional required IDs, then body or params, then optional request config. For a new method with several values or values likely to evolve, a single parameter object is an **Acceptable variation** when it makes path/query/body boundaries clearer; remain consistent within the domain.

```ts
import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"

export type EntityListParams = {
  limit?: number
  offset?: number
  q?: string
}

export type EntityResponse = {
  entity: Entity
}

export type CreateEntityBody = {
  name: string
}

export const entityService = {
  retrieve: (id: string, config?: ApiRequestOptions) =>
    apiGet<EntityResponse>(
      `/store/entities/${encodeURIComponent(id)}`,
      config,
    ),
  list: (params?: EntityListParams, config?: ApiRequestOptions) =>
    apiGet<EntityListResponse>("/store/entities", { ...config, params }),
  create: (body: CreateEntityBody, config?: ApiRequestOptions) =>
    apiPost<EntityResponse, CreateEntityBody>("/store/entities", body, config),
}
```

The helper's generic is the explicit `Promise` data type; it unwraps Axios's `response.data`. An explicit `Promise<...>` annotation is optional because the helper infers it accurately. Do not create a local Axios instance, repeat base URL/header logic, return the Axios response object accidentally, or catch and fabricate success/fallback data.

### Parameters, paths, queries, and payloads

- Keep path IDs/codes as required `string` values unless OpenAPI says otherwise. Apply `encodeURIComponent` to every dynamic path segment. `paymentService.retrievePaymentResult` is the existing safe example; unencoded segments elsewhere are **Legacy** and **Should not be copied**.
- Separate path values, query params, request body, and `ApiRequestOptions`. Never put request options into the backend payload.
- Match exact OpenAPI names and primitive/enum/array types. Do not rename backend fields unless an explicit mapper converts a form/view model into the API body.
- Use `config.params`, not manual query-string concatenation. The client omits `undefined` and `null`, serializes `Date` as ISO, repeats arrays as `key[]=value`, and stringifies other scalar values. Confirm that array convention against the endpoint before relying on it. Nested-object serialization is not established and is **Needs verification**.
- Use explicit defaults only when verified. `orderService.cancelToWallet` and wallet checkout have documented reason defaults; do not generalize those defaults.
- Pagination is endpoint-specific. Existing list types use `limit`/`offset`; responses may include `count`, and the store-credit response also declares `offset`/`limit`. Preserve the exact wrapper instead of inventing one.
- Send booleans and numbers as their contract types. Use contract enum unions where useful. Keep dates as OpenAPI strings in service types unless a centralized transport transform is introduced; do not parse or format them in a service.
- For POST/PATCH bodies, model required versus optional properties exactly. Omitted means absent; send `null` only when the schema permits it. Partial updates must use the endpoint's partial schema, not `Partial<Entity>` by assumption.
- Form values are not automatically API payloads. Map them at the appropriate feature/data boundary when names, nullability, dates, or units differ.

`ApiRequestOptions` excludes `url`, `method`, `data`, and top-level Axios `params`, then restores typed `params?: object`. It can carry headers and Axios options such as `signal`. Services must not let config override their method, URL, or body.

## Response typing and type ownership

Reuse `@medusajs/types` `HttpTypes` for core Medusa entities, bodies, and wrappers only after confirming the checked-in contract agrees. Custom location, payment-result, wallet, and cancellation contracts are manually maintained beside their services. No OpenAPI-generated TypeScript types were found.

Use these ownership rules:

| Type | Owner |
| --- | --- |
| Accurate shared backend/domain entity | Existing `HttpTypes`, shared API/domain type, or a deliberately shared domain type |
| Service request/query/body | The owning service module unless genuinely shared |
| Endpoint response/wrapper | The owning service module unless a verified shared wrapper exists |
| UI view model or derived display shape | Feature/view layer |
| Form input/schema type | Owning form/feature; map it to the API body |
| React Query options/mutation variables | `src/queries` or the owning feature query layer |

Single resources commonly retain wrappers such as `{ cart }`, `{ customer }`, or `{ wallet }`; collections retain resource arrays and documented metadata. Services return the entire decoded body. Hooks/options may select a nested resource when that cache intentionally represents it, as product detail does. Keep unwrapping consistent per query key; do not make a service sometimes return a wrapper and sometimes a nested value.

Represent OpenAPI `nullable: true` as `T | null`; represent non-required properties with `?`; use both when a field may be absent or null. Preserve documented unions/enums. For a status-only JSON response, type its exact object. For `204 No Content`, first verify the client behavior and use an appropriate no-content type such as `void`; do not call a JSON wrapper by analogy or assume every mutation returns data. No current service establishes a `204` pattern, so this is **Needs verification** for the first such endpoint.

Do not use `any`, broad `Record<string, unknown>` as a substitute for an available schema, or `as SomeType` to conceal disagreement. An index signature is acceptable only when the OpenAPI schema explicitly permits additional properties or the unavoidable mismatch is documented. API error bodies are normalized centrally and are not success unions.

## Shared client, authentication, and headers

The canonical client is `src/lib/api/client.ts`, imported through `@lib/api`. Its one Axios instance uses:

- `NEXT_PUBLIC_MEDUSA_BACKEND_URL` as `baseURL`;
- a 10-second timeout;
- `withCredentials: true` for browser cookie transport;
- `x-medusa-locale: fa` on every request;
- `x-publishable-api-key` when `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` exists;
- the shared parameter serializer described above; and
- a response interceptor that rejects with normalized `ApiError`.

There is no request retry or token-refresh interceptor. Cancellation is Axios-config based. Never create another Axios instance in a service, duplicate the base URL, manually repeat shared locale/publishable headers, bypass interceptors, or put secrets in frontend environment values.

OpenAPI declares customer bearer/session schemes on protected custom wallet/store-credit routes. Browser requests rely on `withCredentials`, but the application auth token is an HTTP-only `_medusa_jwt` cookie and cannot be read by browser services. Authenticated server wrappers in `src/lib/data` call server-only `getStoreRequestHeaders()` from `src/lib/data/cookies.ts` and pass `{ headers }`, producing `Authorization: Bearer ...`. Keep cookie access and bearer construction there, never in a service that may execute in the browser. Public route visibility is not authorization; backend enforcement remains mandatory. Add custom headers only when the exact endpoint requires them and the shared client does not already own them.

The Medusa SDK at `src/lib/config.ts` remains active in older server data code. Match the existing owner; do not introduce a third transport. New endpoint definitions for this layer use the canonical Axios helpers.

## Errors and cancellation

The Axios response interceptor converts failures to `ApiError` with a safe message and optional `status`, `code`, and raw `details`. A service should let that rejection propagate. It must not toast, translate, navigate, log sensitive payloads, swallow errors, return an empty success object, or erase backend validation details. Query hooks/features own retry, invalidation, and user-facing translated feedback; components own rendering error/retry states. Some server data wrappers additionally pass errors through `medusaError`; that is orchestration outside the service layer.

`Common`: methods accept `config?: ApiRequestOptions`, so callers can pass `{ signal }`. Cart line mutation adapters do this. React Query query functions do not generally forward their supplied signal, so query cancellation is **Needs verification**, not a repository-wide convention. If adding it, forward the query function's `signal` through existing config rather than inventing another option shape, and verify server/client compatibility.

## Dates and monetary values

OpenAPI date-time fields are ISO-compatible strings (for example wallet `created_at`, `updated_at`, and nullable `processed_at`). Keep them raw in transport/cache types. Parsing, Persian formatting, semantic timestamp choice, and timezone decisions belong in feature or centralized formatting utilities. The repository has no global timezone transform, so timezone policy is **Needs verification**.

Persisted/API commerce values are Rial (`irr`); UI display and user-entered top-up values are Toman. Services preserve Rial and never divide by 10 for display. Endpoints expecting Rial receive Rial. The verified wallet top-up input converts Toman to integer Rial before it reaches the service. Display conversion belongs in `src/lib/util/money.ts`/view utilities. Never infer units from a field name: check OpenAPI and, for every monetary endpoint, the backend validator/route/workflow.

## React Query boundary

| Layer | Responsibility |
| --- | --- |
| Service function | Exact request construction, canonical client call, typed response, propagated transport errors |
| React Query hook/options | Key, `enabled`, query function, stale/GC time, retry, pagination/select, mutation variables, invalidation, cache writes, optimistic updates |
| Component | Rendering, interaction, loading/error/empty states, translated user feedback |

Keys belong in `src/queries/keys.ts`, never service files. Queries import exact service modules and commonly return the service response unchanged; intentional selection/derived pagination happens in query options/functions. Mutations adapt UI variables into service arguments and invalidate every affected domain. Preserve online payment, wallet checkout, and wallet top-up as independent flows. Service functions must remain plain promise-returning functions so React Query can call them without UI or cache dependencies.

## Adding a service function

1. Identify the backend domain and search for its existing service.
2. Inspect the exact endpoint in `openapidoc.json` using the mandatory workflow above.
3. Inspect the backend route, validator/schema, workflow, and response if the generated contract is incomplete or inconsistent.
4. Confirm method, path, path encoding, queries, body, auth/headers, success/error statuses, response wrapper, nullability, dates, and units.
5. Reuse accurate `HttpTypes` or shared domain types; add focused request/response types beside the service otherwise.
6. Implement with `apiGet/Post/Patch/Delete`, structured `params`, an exact body, and optional `ApiRequestOptions` where callers need it.
7. Export through the existing named service object and update the barrel only if that domain uses it.
8. Add/update React Query hooks/options separately; for mutations trace all invalidation/cache effects.
9. Add tests only if a verified service-test pattern exists. Currently none does.
10. Run the narrowest checks, `git diff --check`, and update this guide if a genuinely new canonical pattern was introduced.

## Adding a service file

1. Confirm no existing domain service is appropriate; do not group by page/component.
2. Choose the existing lowercase domain-based filename and inspect multiple neighboring services.
3. Verify every included endpoint against `openapidoc.json` and backend code where needed.
4. Use `@lib/api` helpers and reuse accurate shared/domain types.
5. Keep the file focused; keep React Query, forms, translations, and UI logic out.
6. Add named exports and update `services/index.ts` only when following the applicable barrel pattern.
7. Add tests where supported, then run validation.

## Review checklist

- [ ] Exact OpenAPI path and HTTP method match.
- [ ] Every dynamic path parameter is present and encoded.
- [ ] Query names/types/array encoding and body schema match.
- [ ] Auth, credentials, publishable key, and any custom headers are correct.
- [ ] All success statuses, including `201`/`204`, are handled.
- [ ] Response wrapper, pagination metadata, enums, optional, and nullable fields are accurate.
- [ ] Dates stay raw and monetary values stay Rial at the service boundary.
- [ ] Existing accurate entity types are reused; no guessed/duplicated types, `any`, or unsafe casts.
- [ ] The canonical client is used; no inline Axios instance, manual shared headers, or hand-built query string.
- [ ] Errors propagate; no fallback success, toast, translation, navigation, UI state, query key, or invalidation exists in the service.
- [ ] React Query callers receive a stable promise/response shape and affected mutation caches are handled outside the service.

## Common mistakes and classifications

| Pattern | Classification | Guidance |
| --- | --- | --- |
| Shared `@lib/api` helpers and one configured Axios client | Canonical | Preserve transport behavior and normalized errors. |
| Domain-based service module with named service object | Canonical | Add related endpoints to the same resource family. |
| Explicit response/body generics and accurate `HttpTypes` reuse | Canonical | Verify against OpenAPI before reuse. |
| `config.params` with the shared serializer | Canonical | Match exact parameter names and verify array encoding. |
| Optional `ApiRequestOptions` as the last argument | Common | Enables server headers and Axios signal without coupling. |
| Flat `<domain>.ts` service file | Common | This is the dominant naming style. |
| `wallet/index.ts` directory module | Acceptable variation | Existing domain exception; direct imports are required today. |
| Service response wrapper selected/derived in a query function | Acceptable variation | Keep the resulting cache shape consistent. |
| Unencoded dynamic path interpolation | Legacy / Should not be copied | Encode each segment; several older core methods omit it. |
| Broad `Record<string, unknown>` query types | Legacy / Needs verification | Some list services use it because core OpenAPI detail is sparse; prefer exact verified types. |
| Page/feature `services` orchestration calling domain services | Common | Checkout uses this for feature orchestration; it is not an API contract owner. |
| Page-based API service or direct API call in a component | Should not be copied | Put endpoint ownership in `src/lib/api/services`. |
| Direct Axios instance, `fetch`, duplicate base URL, or manual shared headers | Should not be copied | Use the canonical client/interceptors. |
| `any`, unsafe cast, guessed wrapper/field, swallowed Axios error | Should not be copied | Resolve/document the contract mismatch. |
| Query keys, invalidation, toast, translation, or navigation in a service | Should not be copied | Keep it in query/UI layers. |
| Rial-to-Toman display conversion in a service | Should not be copied | Preserve Rial; format at the view boundary. |
| Assuming every success is `200` JSON | General recommendation | Inspect statuses and explicitly accommodate `201`/`204`. |
| General query `AbortSignal` forwarding | Needs verification | Axios supports it; only cart mutation adapters currently pass signals. |
| Nested query-object serialization | Needs verification | The current serializer only explicitly handles top-level scalars, dates, and arrays. |

## Contract mismatches requiring verification

| Endpoint | OpenAPI definition | Frontend assumption | Actual backend behavior | Recommended source of truth / impact | Classification |
| --- | --- | --- | --- | --- | --- |
| `POST /store/orders/{id}/cancel-to-wallet` | `CancelOrderToWalletResponse` requires `already_processed` and `payment_source`; `store_credit` is optional. Statuses include `200`, `400`, `401`, `403`, `404`, `409`, default. | `CancelOrderToWalletResponse` omits `already_processed` and `payment_source`, and narrows `store_credit` members as optional. | Route returns `{ success: true, ...result }` from `cancelOrderToWalletWorkflow`. | Verify workflow output against the OpenAPI schema, then align the manual type in a production-code task. Callers cannot safely use the omitted fields today. | Legacy / Needs verification |
| Dynamic path parameters across core services | OpenAPI declares required path parameters such as cart/order/product/region IDs and location codes. | Most services interpolate raw IDs/codes; only payment result explicitly encodes its ID. | Backend reads decoded route params. | OpenAPI plus backend router are authoritative. Encode every new/changed segment; audit old calls separately to avoid behavioral scope creep. | Legacy / Should not be copied |
| Core Medusa query/body details | Several generated core operations in this checked-in document expose path/status information but omit detailed query and request-body schemas/operation IDs. | Services rely on `HttpTypes` and known Medusa shapes for carts, products, shipping, and payments. | Core handlers are supplied by Medusa rather than local route files. | Compare `HttpTypes`, installed Medusa version, runtime docs/backend behavior, and regenerated OpenAPI before changing a core call. Guessing may send unsupported fields or mistype wrappers. | Needs verification |
| `WalletTopUpResponse.status` and permissive custom fields | OpenAPI top-up responses contain `top_up`; initiate also contains `payment`. `WalletTopUp` allows additional properties but documents core fields. | Manual types add optional response `status`, several optional core fields, and index signatures. | Local routes return `{ top_up }` or `{ top_up, payment }`; no top-level `status` is constructed. | Local route plus OpenAPI are aligned sources. Remove/narrow legacy permissiveness only in a dedicated production-code task after checking consumers. | Legacy / Needs verification |

## Repository references inspected

- `src/lib/api/{client,config,errors,index}.ts` and every file under `src/lib/api/services`.
- `src/queries/{keys,cart,categories,category-products,locations,orders,payment,products,regions,wallet}.ts`, plus representative query option files and payment-result/checkout consumers.
- `src/lib/data/{cookies,wallet,orders,cart}.ts` for authenticated server headers and orchestration boundaries.
- `openapidoc.json`, including representative cart, category, customer, shipping, location, order, product, region, variant, payment, store-credit, and wallet paths and component schemas.
- Local backend routes/validators for locations, wallet reads/top-up, store-credit cart completion, order cancellation, and payment results.

# Backend module structure and alignment tasks

The [module guide](overview.md) defines the **Canonical** layout. `location` illustrates a persistent module with reference data and a seed. `otp-auth` illustrates the same layout with an external adapter and colocated unit tests. The [Medusa configuration](../../medusa-config.ts) registers all eight directories.

## Reference layouts

```text
src/modules/
├── location/
│   ├── index.ts, service.ts, types.ts, errors.ts
│   ├── models/{province,city}.ts
│   ├── migrations/
│   ├── data/iran-locations.ts
│   └── seed.ts
└── otp-auth/
    ├── index.ts, service.ts, types.ts, errors.ts, phone.ts
    ├── models/{otp-challenge,otp-verification-attempt}.ts
    ├── migrations/
    ├── providers/{sms-provider,kavenegar-client}.ts
    └── __tests__/
```

- **location** uses the `location` token. Its service lists active provinces and cities and validates province/city pairs. The seed uses stable codes and creates provinces before cities. The package script and production seed registration depend on the current entry point. [Module](../../src/modules/location) · [API routes](../../src/api/store/locations) · [Storefront query](../../../storefront/src/queries/locations.ts) · [Seed rules](../data/migrations-and-seeds.md)
- **otp-auth** uses the `otpAuth` token. Its service handles issuance, rate limits, expiry, one-time consumption, and customer JWT issuance. The configuration declares Auth, Customer, and Locking dependencies. The SMS adapters live under `providers/`. Unit tests cover the OTP lifecycle, phone normalization, and SMS transport. [Module](../../src/modules/otp-auth) · [API routes](../../src/api/store/auth/otp) · [Storefront client](../../../storefront/src/lib/api/services/auth.ts)
- **Should not be copied** applies to inline route validation and broad type assertions in the reference implementations. New routes use a separate schema and central middleware. [Module guide](overview.md) · [Storefront OpenAPI snapshot](../../../storefront/openapidoc.json)

## Remaining modules

| Directory | Current layout and ownership | Status |
| --- | --- | --- |
| [checkout-admission](../../src/modules/checkout-admission) | `index.ts`, `service.ts`, `models/`, `migrations/`, and unit tests. Owns cart admission, SEP transaction claims, gateway fixtures, and gateway call records. | **Common** |
| [order-cancellation](../../src/modules/order-cancellation) | Persistent module owning cancellation records. Shared ledger credit helpers live in `src/workflows/wallet/settlement-credit.ts`. | **Common** |
| [payment-result](../../src/modules/payment-result) | Persistent module owning the payment result projection, shared `status.ts` contract/Persian messages, and unit tests. | **Common** |
| [wallet-top-up](../../src/modules/wallet-top-up) | Persistent module with top-up, gateway call, and discrepancy review models, configuration, projection, and unit tests. Shared wallet locks live in `src/workflows/wallet/wallet-lock.ts`. | **Common** |
| [payment-sep](../../src/modules/payment-sep) | `index.ts`, `provider.ts`, the Jibimo transport for SEP, fixtures, amount policy, capture classification, gateway evidence recording, and unit tests. The provider delegates evidence persistence to its owning modules. | **Acceptable variation** |
| [payment-jibimo](../../src/modules/payment-jibimo) | `index.ts`, `provider.ts`, configuration, mock client, helpers, mock verifier/redirect helpers under `completion/`, and unit tests. Medusa still resolves the provider when deleting persisted sessions. Order completion runs through `completeVerifiedJibimoPaymentWorkflow` in `src/workflows/cart/complete-verified-jibimo.ts`; the unused real verifier placeholder is retired. | **Acceptable variation** for provider layout. **Legacy** mock gateway helpers. |

## Implementation tasks

| Task | Work | Acceptance criteria | Status |
| --- | --- | --- | --- |
| 1. checkout-admission | Confirmed registration and ownership of the four models; added unit tests for repeated/conflicting claims, live/fixture namespace isolation, and gateway call lifecycle. | The existing layout is verified. Tests cover a repeated identical claim and conflicting claims across checkout and top-up. Identifiers and live/fixture separation are preserved. | Aligned |
| 2. payment-result | Moved shared `PaymentResultStatus` and `PAYMENT_RESULT_MESSAGES_FA` to `payment-result/status.ts`; updated `GET /store/payment/results/:result_id` and added unit tests. | The response, Persian messages, result access controls, and Jibimo completion output retain their current behavior. | Aligned |
| 3. wallet-top-up | Relocated shared locks to `src/workflows/wallet/wallet-lock.ts` (`wallet-top-up-attempt:<topUpId>` / `order-settlement:<orderId>` -> `wallet-settlement:<customerId>:<currency>`; standalone `wallet-top-up-sep-issuance:<customerId>`, 30s timeout) and updated all callers. | Projection behavior, lock keys and order, Rial amounts, and concurrency semantics are preserved. Repeated top-up confirmation credits the wallet once. | Aligned |
| 4. order-cancellation | Relocated shared `creditSettlementOnce` / `recoverSettlementCredit` to `src/workflows/wallet/settlement-credit.ts` and updated cancellation, SEP settlement, and top-up callers together; added unit tests. | Retry after partial failure recovers a single valid ledger transaction. Cancellation status and transaction references are preserved. | Aligned |
| 5. payment-sep | Verified provider and transport boundaries against owning modules; added unit coverage for `recordSepGatewayEvidence`. | Provider registration and the `sep` identifier are preserved. Relevant provider, amount policy, capture, and SEP flow tests pass. | Aligned |
| 6. payment-jibimo | Converted completion helper to typed `completeVerifiedJibimoPaymentWorkflow`, updated order callback, retired placeholder, and added unit + HTTP retry/recovery coverage. | Typed workflow preserves cart lock scope, session/Rial checks, callback retry idempotency, capture recovery, persisted-session deletion, and wallet top-up independence. | Aligned |

Confirm each existing layout and scope changes to verified ownership or contract issues. Add directories only when they contain code or data. Trace every import and runtime contract before moving shared status definitions or helpers. Coordinate tasks 3 and 4 on lock and settlement ownership.

## Resolved follow-up tasks

### Jibimo completion workflow (Closed)

- **Implementation:** Replaced the helper in [complete-verified-jibimo.ts](../../src/workflows/cart/complete-verified-jibimo.ts) with the typed Medusa workflow `completeVerifiedJibimoPaymentWorkflow` (`complete-verified-jibimo-under-lock` holding `withCartAdmission` across `validate-and-mark-jibimo-session`, `complete-jibimo-cart`, and `capture-jibimo-payment`, delegating cart completion and capture to `completeCartWorkflow` and `capturePaymentWorkflow`). [Order callback](../../src/api/payment/gateways/jibimo/callback/route.ts) invokes the workflow while keeping request parsing, idempotent `persistPaymentResult` upsert (`IDX_payment_result_trx_unique` race recovery), and redirects at the HTTP boundary; the wallet top-up callback remains independent.
- **Verification:** `complete-verified-jibimo.unit.spec.ts` (18 tests) and `payment-jibimo/__tests__/*.unit.spec.ts` verify lock ordering, Rial integer/ownership/session checks, consecutive workflow retry idempotency, and single capture recovery. `cart-repricing-jibimo.spec.ts` (3/3 HTTP tests) verifies callback completion, duplicate/trailing-failure callback idempotency, overlapping concurrent successful callbacks (single order, single capture, single `payment_result`), and single capture recovery on an already-completed order through `completeVerifiedJibimoPaymentWorkflow`.

### SEP checkout default selection (Closed)

- **Root cause:** Test timing in [sep-checkout.spec.ts](../../integration-tests/http/sep-checkout.spec.ts#L1129-L1147), not a Storefront or fixture defect. Storefront `TwoStepCheckout` disables SEP (`aria-pressed="false"`, `reason: "quote_unavailable"`) until `refreshReviewQuote` establishes `quoteRevision`; the test asserted `aria-pressed="true"` immediately on `sep.waitFor()` before `refresh-pricing` settled.
- **Fix & verification:** Updated the Chrome test to wait for `"پرداخت و ثبت سفارش"` to become enabled before asserting default SEP selection on mobile (`390x844`) and desktop (`1280x900`), preserving explicit wallet choice and all cart lifecycle assertions.

## Implementation validation

- `pnpm --filter @petshop/backend test:unit`: 28/28 suites, 233/233 tests passed, 0 skipped.
- `cart-repricing-jibimo.spec.ts` (isolated `sep_integration_local` PostgreSQL + Redis DB 15): 3/3 passed, 0 failed, 0 skipped.
- `pnpm --filter @petshop/backend test:integration:sep` (isolated `sep_integration_local` PostgreSQL + Redis DB 15, `PAYMENT_PROVIDER_MODE=disabled`, `SEP_PROVIDER_MODE=disabled`, Chrome via `SEP_STOREFRONT_PLAYWRIGHT_MODULE`): **89/89 passed, 0 failed, 0 skipped** across all 6 suites (exit code 0):
  - `sep-amount-limits-browser.spec.ts`: 3/3 passed, 0 failed, 0 skipped (earlier batch run hit 1 transient Next.js dev hydration detach in `Wallet top-up`; final full `test:integration:sep` run passed cleanly).
  - `sep-amount-limits.spec.ts`: 17/17 passed, 0 failed, 0 skipped.
  - `sep-cancellation.spec.ts`: 10/10 passed, 0 failed, 0 skipped.
  - `sep-checkout.spec.ts`: 44/44 passed, 0 failed, 0 skipped (including the Chrome cart-lifecycle and default-selection test).
  - `sep-ledger.spec.ts`: 6/6 passed, 0 failed, 0 skipped.
  - `sep-wallet-top-up.spec.ts`: 9/9 passed, 0 failed, 0 skipped (including the Chrome wallet top-up test).
- `pnpm --filter @petshop/backend build` and `git diff --check`: passed. Final verification complete; no remaining blockers or unverified acceptance criteria.
- Run the nearest existing checks from the [testing guide](../engineering/testing.md). SEP HTTP suites cover checkout, wallet top-up, ledger, and cancellation. Verify coverage of each acceptance criterion separately.
- Run the backend build and `git diff --check` for code changes. Use a forward migration for schema changes. File moves alone leave schema history intact.
- For API changes, synchronize runtime schemas, Swagger, and the generated snapshot using the [OpenAPI guide](../api/swagger-openapi.md).

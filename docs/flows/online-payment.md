# Online payment

## Purpose and source of truth

Jibimo pays a cart through Medusa payment collections/sessions. Medusa owns cart/order/payment/capture state; `payment_result` exposes only a sanitized result. This flow is independent of wallet checkout and wallet top-up.

## Preconditions

Authenticated owned checkout-ready cart, address, shipping method, positive Rial total, and provider `pp_jibimo_jibimo`. Real Jibimo mode is not implemented; the provider rejects non-mock mode.

## Happy path

1. Checkout creates/reuses `/store/payment-collections` and creates its Jibimo session with `cart_id`.
2. The provider creates a mock transaction and returns `REQUIRES_MORE` plus `payment_url`.
3. The mock gateway redirects to `/payment/gateways/jibimo/callback` with transaction/status.
4. Callback verifies transaction, session, cart, amount, and currency; completion uses Medusa workflows, then captures once.
5. Callback persists `payment_result` and redirects with `result_id`; UI fetches `/store/payment/results/{result_id}` and clears cart only after verified success with an order ID.

## Failure, compensation, and idempotency

Persisted result/order and capture state guard duplicate success. Later failure cannot replace success; terminal failure without an order cannot become success. MUST NOT duplicate order, completion, or capture. Gateway success followed by partial Medusa failure requires manual recovery; automated recovery/tests are **Needs verification**.

## Prohibited

- Query parameters as proof of success.
- Direct status updates or shared wallet/top-up callback logic.
- Inferring or creating fulfillment; payment completion does neither.

Related: [checkout](checkout.md), [money](../money-and-currency.md), [Swagger/OpenAPI](../../apps/backend/docs/api/swagger-openapi.md).
## Production capability modes

`PAYMENT_PROVIDER_MODE=disabled` is an explicit platform-safe state: online gateway checkout and mock Jibimo wallet recharge are unavailable, while wallet checkout using existing store credit remains a separate workflow. A real gateway must be configured before live commerce is considered ready. Production rejects the mock provider mode.

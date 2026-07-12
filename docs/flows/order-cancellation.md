# Order cancellation to wallet

## Purpose and source of truth

Authenticated customers may cancel an eligible owned order and receive its refundable captured amount as loyalty store credit. Backend Medusa state and the `order_cancellation` audit are authoritative; frontend visibility is UX only.

## Preconditions

Order is owned, not canceled, pre-fulfillment, and has no fulfilled/shipped/delivered quantity or active fulfillment. Payment source is captured Jibimo or store credit; mixed/unknown sources are rejected. Refund destination is always store credit—no gateway refund occurs.

## Happy path

1. POST `/store/orders/{id}/cancel-to-wallet` creates a pending unique audit.
2. Workflow calculates the verified refundable Rial amount and credits with `reference=order_cancellation`, `reference_id=order_cancellation_refund:{order_id}`.
3. It cancels through Medusa, writes refund metadata, and marks the audit completed.

## Failure, compensation, and idempotency

Completed audits reject repeats. If credit exists but a later step fails, compensation marks the audit failed without reversing credit; retry is blocked for manual review. MUST NOT duplicate credit/refund or cancellation effects. Database uniqueness/concurrent-create enforcement needs automated verification.

## Prohibited

- Direct order status mutation, cancellation after fulfillment, mixed-source refund, or automatic retry after an existing credit.
- Treating frontend cancelability as authorization.

Related: [shipping](shipping.md), [money](../money-and-currency.md), [workflow guide](../../apps/backend/docs/workflows/overview.md).

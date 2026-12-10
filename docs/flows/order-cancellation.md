# Order cancellation to wallet

## Purpose and source of truth

Authenticated customers may cancel an eligible owned order and receive its refundable captured amount as loyalty store credit. Backend Medusa state and the `order_cancellation` audit are authoritative; frontend visibility is UX only.

## Preconditions

Order is owned, not canceled, pre-fulfillment, and has no fulfilled/shipped/delivered quantity or active fulfillment. Require a positive refundable amount from a matching wallet debit or captured Jibimo or SEP payment. SEP requires matching verified and applied payment evidence without a known dispute. Unpaid, mixed-source and unknown-source orders are ineligible. Refunds are issued as store credit without a gateway refund call.

## Preparation boundary

Use Medusa's native fulfillment workflow as the preparation boundary. Creating an active fulfillment through the Admin order flow closes customer cancellation. Opening the order or viewing shipment permission has no effect on eligibility. If the fulfillment is canceled, re-evaluate eligibility from current Medusa records. An active fulfillment, fulfilled, shipped or delivered quantities, an existing cancellation audit, or a financial blocker keeps customer cancellation unavailable. Use Medusa's existing order and fulfillment statuses throughout.

Fulfillment creation and customer cancellation recheck eligibility under the same order settlement lock. If cancellation commits first, fulfillment creation is denied. If fulfillment creation commits first, customer cancellation is denied. A pending cancellation settlement holds fulfillment until the outcome is resolved. For SEP, Shipment Permission is required before fulfillment creation and shipment. Eligible customer cancellation may proceed before the 24-hour inquiry. The Storefront shows the action only when the eligibility read returns true and refreshes eligibility after a rejected mutation.

## Happy path

1. POST `/store/orders/{id}/cancel-to-wallet` creates a pending unique audit.
2. Workflow calculates the verified refundable Rial amount and credits with `reference=order_cancellation`, `reference_id=order_cancellation_refund:{order_id}`.
3. It cancels through Medusa, writes refund metadata, and marks the audit completed.

## Failure, compensation, and idempotency

The eligibility read covers new cancellations. A repeat mutation may recover the same cancellation only from a matching original ledger entry. If the credit cannot be proven, keep the settlement held for review. If credit committed before cancellation or audit finalization failed, recover only the unfinished step under the order settlement lock. Use the unique cancellation ledger reference and the shared customer-and-currency wallet lock. Keep the credit distinct from verified unapplied-payment settlement. Keep an already scheduled SEP inquiry after cancellation for financial review only. If later authoritative evidence shows a SEP discrepancy after credit has committed, preserve the order cancellation and original credit and record the evidence for financial review. Do not issue another credit, automatically debit the wallet, reopen the order, or permit dispatch.

## Prohibited

- Direct order status mutation, cancellation after fulfillment, mixed-source refund, or automatic retry after an existing credit.
- Treating frontend cancelability as authorization.

Related: [shipping](shipping.md), [money](../money-and-currency.md), [workflow guide](../../apps/backend/docs/workflows/overview.md).

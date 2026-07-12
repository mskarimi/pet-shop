# Order cancellation to wallet

The storefront shows cancellation only for its derived cancelable state, then posts authenticated `/store/orders/{id}/cancel-to-wallet` with `customer_request`. Backend rules are authoritative.

The workflow verifies ownership, not already canceled, no active fulfillment/shipment/fulfilled quantity, and a recognizable non-mixed payment source. Store-credit orders refund the verified original debit (with metadata/credit-line fallbacks); Jibimo orders refund captured less already-refunded amounts. The workflow:

1. creates a pending unique cancellation audit,
2. credits a store-credit account with `reference=order_cancellation` and `reference_id=order_cancellation_refund:{order_id}`,
3. cancels the Medusa order,
4. writes refund metadata to the order,
5. marks the audit completed.

Existing completed audits reject repeats. A failed audit that already has a credit transaction blocks retry for manual review. Compensation after later failure marks the audit failed but does not reverse the credit, intentionally preventing silent duplicate refunds.

Needs verification: database uniqueness is on `order_id`; migration/schema enforcement and concurrent-create behavior should be tested. No gateway refund is sent for Jibimo—the customer receives store credit.

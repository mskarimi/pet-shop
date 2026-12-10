# Shipping and fulfillment

## Purpose and source of truth

Medusa owns shipping options, fulfillments, shipment, and delivery. The initial seed configures manual fulfillment; no project carrier/tracking/subscriber integration is documented.

## Preconditions and happy path

1. Storefront reads `GET /store/shipping-options?cart_id=...`.
2. Existing attached methods remain. Otherwise checkout selects the first option whose calculated or fixed amount is exactly zero and posts it to `/store/carts/{id}/shipping-methods`.
3. Without a zero-priced option, checkout stops.
4. Online and wallet completion require address plus a method but create no fulfillment. Fulfillment remains an Admin/Medusa operation.

## Cancellation safety

Cancellation MUST be blocked by active/non-canceled fulfillment, fulfilled/shipped/delivered state, or positive corresponding item quantities. Payment capture and order completion leave fulfillment to Admin. For SEP, check Shipment Permission under the order settlement lock before creating fulfillment and again before shipment. An eligible paid order may cancel before a due inquiry. The scheduled inquiry remains active for financial review after cancellation. [SEP shipment and evidence](online-payment.md#admin-shipment-and-evidence)

## Needs verification

Shipping tests, use of `/store/locations/validate` during checkout, carrier/tracking behavior, and subscriber integration are not established.

Related: [checkout](checkout.md), [cancellation](order-cancellation.md), [domain rules](../domain-rules.md).

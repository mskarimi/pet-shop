# Shipping and fulfillment

Shipping options and fulfillment state are Medusa-owned. `initial-data-seed.ts` creates manual fulfillment infrastructure and shipping options. The storefront calls core `GET /store/shipping-options?cart_id=...` and attaches a method with `POST /store/carts/{id}/shipping-methods`.

Current checkout does not offer a user choice: if no method exists, `ensureFreeShippingMethod` selects the first option whose `calculated_price.calculated_amount` or `amount` equals zero. If no zero-price option exists, checkout stops. Existing attached methods are retained.

Both online and wallet completion require address and at least one shipping method. Neither creates a fulfillment. Fulfillment/shipment/delivery occurs through Medusa/admin behavior. Cancellation is blocked by fulfillment status, any non-canceled fulfillment, or positive fulfilled/shipped/delivered item quantities.

Needs verification: there are no shipping tests, no checkout call to the custom province/city validation endpoint, and no documented carrier/tracking/subscriber integration.

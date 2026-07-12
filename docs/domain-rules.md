# Domain rules

- Checkout requires an authenticated customer, a nonempty owned cart, a shipping address, a shipping method, and a positive payable total.
- Storefront checkout copies one saved customer address to both shipping and billing. Backend location routes expose active Iran provinces/cities, but checkout does not call `/store/locations/validate` during payment preparation.
- Online payment is Jibimo-only in checkout (`pp_jibimo_jibimo`) and real Jibimo mode is not implemented. The provider constructor rejects non-mock mode.
- Wallet checkout is full-payment only. The UI enables it only when balance covers the cart total; the backend repeats ownership, balance, currency, address, shipping, and coverage checks.
- Wallet top-up is a separate payment purpose and callback. It accepts a positive integer Rial amount, verifies reference/amount/currency, then credits store credit.
- Cancellation is customer-owned, pre-fulfillment only. Any active fulfillment, fulfilled/shipped/delivered state, or fulfilled quantity blocks it. Refund destination is always store credit.
- Cancellation supports store-credit or captured Jibimo source. Mixed and unknown payment sources are rejected.
- Online success completes the cart and captures the payment through Medusa, but does not create fulfillment. Wallet checkout marks the covered order paid. Fulfillment remains an admin/Medusa operation.
- Promotions can be applied. Storefront gift-card application/removal and discount removal functions are explicit no-ops in `apps/storefront/src/lib/data/cart.ts`.

See the individual [flow documents](flows/checkout.md). Any relaxation of these rules requires tracing both UI guards and backend validation.

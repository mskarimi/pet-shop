# Checkout flow

Entry: `/account/checkout` (`apps/storefront/src/app/(main)/account/@dashboard/checkout/page.tsx`). The Server Component prefetches `customers/me`, redirects anonymous users, dehydrates React Query, and renders client-driven `TwoStepCheckout`.

1. Client queries hydrate customer, cart, Iran region, and wallet.
2. Address step selects a saved address. `applyCheckoutAddress` posts it as both shipping and billing plus customer email.
3. Review supports debounced quantity edits/deletion.
4. On payment, checkout reapplies the address, retrieves the cart, and `ensureFreeShippingMethod` selects the first available option whose calculated or fixed amount is exactly `0` if none is already attached.
5. The selected payment method branches to [online payment](online-payment.md) or [wallet checkout](wallet.md).

The cart is authoritative in Medusa; `_medusa_cart_id` only points to it. Completed/missing/unusable carts clear the cookie and cache tags. React Query cart mutations invalidate `queryKeys.carts.all`.

Failure handling is user-facing and localized. Address/shipping/payment preparation must finish before redirect. Needs verification: there is no protection against a stale debounced quantity mutation racing the payment click beyond disabling while the mutation reports pending.

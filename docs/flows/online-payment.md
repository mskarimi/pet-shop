# Online payment

This flow is independent of wallet checkout and wallet top-up.

1. Checkout creates/reuses `/store/payment-collections`, then posts a session to `/store/payment-collections/{id}/payment-sessions` with provider `pp_jibimo_jibimo` and `cart_id`.
2. Provider `payment-jibimo/provider.ts` creates a mock transaction and returns `REQUIRES_MORE` plus `payment_url`. Real mode throws as unimplemented.
3. Mock gateway `/payment/gateways/jibimo/mock` redirects to `/payment/gateways/jibimo/callback` with `trx` and terminal mock status.
4. Callback finds/verifies the Medusa payment session; on success `completeVerifiedJibimoPayment` validates cart, collection/session amount and currency, completes the cart, then captures the payment through `capturePaymentWorkflow`.
5. Callback persists/updates a `payment_result` and redirects to storefront `/payment-result?result_id=...`. The UI reads `/store/payment/results/{result_id}` and clears the active cart only for success with an order ID.

Duplicate success is guarded by the persisted result/order and capture checks. A later failure cannot replace a successful result; a terminal failure without an order cannot later become success. Session metadata records verification/capture context.

No fulfillment is created. Needs verification: payment completion failure after gateway success is stored as failed even if a partial Medusa side effect occurred; recovery is operational/manual, with no automated tests.

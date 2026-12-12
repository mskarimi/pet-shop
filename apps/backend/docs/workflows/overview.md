# Custom workflows and completion pipelines

## Store-credit checkout

`src/workflows/cart/complete-cart-with-store-credit.ts` validates an owned checkout-ready cart, applies full store-credit coverage, completes via core flow, marks payment paid, verifies the exact debit, and records payment metadata. Completed cart retries can return the existing order; an orphan debit blocks retry.

## Cancellation

`src/workflows/order-cancellation/cancel-order-to-wallet.ts` detects payment source and refundable amount, creates an audit, credits store credit, cancels the order, writes metadata, and completes the audit. Credit occurs before cancellation; compensation marks the audit failed and future retry is blocked when a transaction exists.

## Wallet locks and settlement credits

`src/workflows/wallet/wallet-lock.ts` and `src/workflows/wallet/settlement-credit.ts` own the shared customer/attempt locking helpers and idempotent store-credit settlement/recovery helpers used across cancellation, SEP settlement, store-credit checkout, and wallet top-up workflows.

## Online completion workflow

`src/workflows/cart/complete-verified-jibimo.ts` defines the typed Medusa workflow `completeVerifiedJibimoPaymentWorkflow`. Under `withCartAdmission` (`checkout-admission:<cartId>`), it runs three explicit steps to validate/mark the verified `pp_jibimo_jibimo` session, complete the cart once via `completeCartWorkflow`, and capture once via `capturePaymentWorkflow` (recovering capture on an already-completed order with an uncaptured payment).

Do not call these internals from a new route without preserving actor validation and error semantics. `reason` is accepted by wallet checkout but currently not used in the workflow's financial metadata; Needs verification before treating it as an audit field.

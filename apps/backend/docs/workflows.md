# Custom workflows and completion pipelines

## Store-credit checkout

`src/workflows/cart/complete-cart-with-store-credit.ts` validates an owned checkout-ready cart, applies full store-credit coverage, completes via core flow, marks payment paid, verifies the exact debit, and records payment metadata. Completed cart retries can return the existing order; an orphan debit blocks retry.

## Cancellation

`src/workflows/order-cancellation/cancel-order-to-wallet.ts` detects payment source and refundable amount, creates an audit, credits store credit, cancels the order, writes metadata, and completes the audit. Credit occurs before cancellation; compensation marks the audit failed and future retry is blocked when a transaction exists.

## Online completion helper

`src/modules/payment-jibimo/completion/payment-completion.ts` is not a Medusa workflow definition but orchestrates core workflows after verified gateway return. It verifies cart/session/collection, completes once, and captures only when not already captured.

Do not call these internals from a new route without preserving actor validation and error semantics. `reason` is accepted by wallet checkout but currently not used in the workflow's financial metadata; Needs verification before treating it as an audit field.

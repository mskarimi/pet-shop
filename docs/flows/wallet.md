# Wallet and wallet checkout

Balance/transactions belong to loyalty plugin module `store_credit`; `/store/customers/me/wallet` lists the authenticated customer's accounts and calls `retrieveAccountStats`. The custom response selects the requested/first currency account and exposes raw Rial balance.

Wallet checkout posts `/store/carts/{cart_id}/complete-with-store-credit`. It is intentionally independent of the Jibimo order-payment callback:

1. Authenticate and verify cart ownership, currency, items, address, shipping method, and usable email (phone OTP customers may receive a `@phone.local` placeholder).
2. Find the same-currency store-credit account, calculate payable Rial, reject insufficient balance or a pre-existing matching debit on an incomplete cart.
3. Remove stale credit lines when needed, add store credit for full coverage, and require remaining payable total to be zero.
4. Complete the cart, find the created order, ensure a zero/payment collection is marked paid, verify the debit (`reference=cart`, `reference_id=cart_id`, exact amount), and persist debit/account metadata on the order.
5. Return the order and wallet; storefront redirects to `/payment-result?wallet_success=1&order_id=...` and clears cart state.

Completed-cart retries return `already_completed: true` when an order exists and repair missing payment metadata. An incomplete cart with an existing debit is deliberately blocked for manual support to prevent a double debit.

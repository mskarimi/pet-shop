# Wallet top-up

This is independent of order payment: it has its own `wallet_top_up` record, payment purpose, callback, result mode, and no cart/order completion.

1. User enters Toman; storefront multiplies by 10 and posts Rial to authenticated `/store/wallet/top-up/initiate`.
2. Backend creates a pending top-up with unique `payment_reference`, fixed `irr`/`jibimo`, then creates a mock transaction with `purpose=wallet_top_up` and returns its redirect URL.
3. `/payment/wallet/jibimo/callback` finds by reference or transaction, moves to processing, verifies success plus exact reference, amount, and currency, then creates/finds a store-credit account and credits it with `reference=wallet_top_up`, `reference_id=top_up.id`.
4. It records transaction/account IDs and redirects to `/payment-result?type=wallet_top_up&top_up_id=...`; the UI queries the authenticated top-up endpoint and invalidates wallet/top-up queries on success.

Succeeded and terminal-failure callbacks are ignored/redirected without another credit. Needs verification: if store credit succeeds but updating the top-up to `succeeded` fails, a retry may credit again; no transaction lookup/idempotency guard or automated recovery test was found. Only GET is exported for the callback although the handler can parse a body.

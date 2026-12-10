# Wallet top-up

## Purpose and source of truth

Top-up credits loyalty `store_credit` through its own `wallet_top_up` attempt, purpose, callback, and result mode. It never completes a cart/order and is independent of online and wallet checkout.

## Preconditions

Development mock mode, an authenticated customer and positive safe-integer input. UI accepts Toman, multiplies once by 10, and sends Rial; backend fixes `irr`/`jibimo` and verifies reference, amount, and currency.

## Happy path

1. POST `/store/wallet/top-up/initiate` creates a pending attempt with unique `payment_reference` and returns the mock redirect.
2. `/payment/wallet/jibimo/callback` finds the attempt, moves it to processing, and verifies terminal success plus exact values.
3. Backend creates/finds the account and credits with `reference=wallet_top_up`, `reference_id=top_up.id`.
4. It records transaction/account IDs and redirects with `type=wallet_top_up&top_up_id=...`; UI fetches authenticated status and invalidates wallet/top-up queries on success.

## Failure, compensation, and idempotency

The callback serializes account and ledger work by customer and currency. A database constraint permits one credit per top-up reference. If the credit commits before status persistence, the next callback recovers its exact account, reference, amount and transaction ID. An unresolved write remains processing for review. The callback accepts GET.

## Prohibited

- Reusing cart/order payment callbacks or completion logic.
- Sending Toman to the backend or crediting without exact reference/amount/currency checks.

Related: [wallet checkout](wallet.md), [money](../money-and-currency.md), [testing](../testing-strategy.md).

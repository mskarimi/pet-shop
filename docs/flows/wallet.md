# Wallet checkout

## Purpose and source of truth

Loyalty `store_credit` owns balance/transactions. `/store/customers/me/wallet` exposes authenticated raw Rial balance. Full-payment wallet checkout uses `/store/carts/{cart_id}/complete-with-store-credit` and is independent of Jibimo payment and top-up.

## Preconditions

Owned checkout-ready cart, items, address, shipping method, usable email, matching `irr` account, and balance covering the full payable total. Backend repeats all UI checks.

## Happy path

1. Authenticate and verify ownership, currency, cart state, address, shipping, and email.
2. Reject insufficient balance or a matching debit on an incomplete cart; remove stale credit lines and apply exact full coverage.
3. Require remaining payable total zero, complete through Medusa, locate the order, and mark its zero/payment collection paid.
4. Verify one exact debit (`reference=cart`, `reference_id=cart_id`) and persist payment metadata.
5. Return order/wallet; UI clears cart state and redirects to the wallet result.

## Failure, compensation, and idempotency

Completed-cart retry returns the existing order and may repair missing payment metadata. An incomplete cart with an existing debit is blocked for manual support. MUST NOT duplicate debit, order, or paid effects.

## Prohibited

- Partial wallet payment, direct balance/status mutation, Jibimo callback reuse, or inferred fulfillment.
- Trusting frontend balance/ownership checks as authoritative.

Related: [checkout](checkout.md), [top-up](wallet-topup.md), [money](../money-and-currency.md).

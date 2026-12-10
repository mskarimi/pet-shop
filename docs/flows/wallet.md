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

A completed-cart retry reads the persisted winning payment outcome. A wallet admission with a committed debit but an unresolved order remains reserved for manual review. A failed admission can release only after confirming the absence of a debit and order and reconciling cart credit lines.

Cart admission commits before wallet checkout takes the customer-and-currency wallet lock and enters the core cart workflow. Balance reads and debits use that lock. Cancellation takes its order settlement lock before the wallet lock. Unapplied SEP settlement takes its payment attempt lock before the wallet lock.

## Prohibited

- Partial wallet payment, direct balance/status mutation, Jibimo callback reuse, or inferred fulfillment.
- Trusting frontend balance/ownership checks as authoritative.

Related: [checkout](checkout.md), [top-up](wallet-topup.md), [money](../money-and-currency.md).

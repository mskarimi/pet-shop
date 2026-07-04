# Order cancellation to wallet

`POST /store/orders/:id/cancel-to-wallet` is a customer-authenticated backend flow that cancels an eligible paid, unfulfilled order and settles the refundable captured amount as store credit instead of refunding the original payment gateway.

Wallet balance is owned by `@medusajs/loyalty-plugin`'s `store_credit` module. This custom `order-cancellation` module only stores audit/idempotency records (`pending`, `completed`, `failed`) and enforces a partial unique index for active cancellation attempts per order.

The workflow credits the loyalty store-credit account using module transaction APIs, records the transaction reference as the order ID, and then marks the order canceled using the lower-level order cancellation step. It intentionally does not call payment refund workflows or provider refund APIs.

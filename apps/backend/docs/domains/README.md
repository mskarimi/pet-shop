# Backend domain flow map

Business-flow documentation is shared across backend and storefront because the guarantees cross both applications. These repository documents are the canonical sources; backend API and workflow documents should link to them rather than restate the flows.

- [Domain rules](../../../../docs/domain-rules.md)
- [Checkout](../../../../docs/flows/checkout.md)
- [Online payment](../../../../docs/flows/online-payment.md)
- [Wallet checkout](../../../../docs/flows/wallet.md)
- [Wallet top-up](../../../../docs/flows/wallet-topup.md)
- [Order cancellation](../../../../docs/flows/order-cancellation.md)
- [Shipping and fulfillment](../../../../docs/flows/shipping.md)
- [Money and currency](../../../../docs/money-and-currency.md)

Use the [workflow overview](../workflows/overview.md) for backend orchestration details. Online payment, wallet checkout, and wallet top-up have independent callbacks and completion logic; no flow may infer fulfillment from payment completion.

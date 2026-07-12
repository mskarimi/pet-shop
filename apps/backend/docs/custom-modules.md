# Custom modules

- `otp-auth`: OTP challenge persistence, Iranian phone normalization, SMS provider abstraction, and customer auth integration. Only phone normalization has tests.
- `location`: `province`/`city` models, active store listing and pair validation, Iran dataset/seed. It is not linked to Medusa address or fulfillment models.
- `payment-jibimo`: Medusa payment provider, mock client/UI, verification, callback redirects, completion/capture logic. Real verifier is a placeholder and real mode is rejected.
- `payment-result`: persisted sanitized payment callback result keyed by custom ID/trx data and exposed by result endpoint.
- `wallet-top-up`: attempt record with customer, Rial amount/currency, gateway/reference, state, store-credit transaction, failure, verification data, and processed time. Actual balance is not stored here.
- `order-cancellation`: unique-per-order audit with refund amount/currency, state, reason, store-credit IDs, and error. The Medusa order remains authoritative for cancellation state.

The loyalty plugin's `store_credit` module is external but central: wallet accounts, stats/balance, debit from cart credit lines, top-up credits, and cancellation credits all live there.

No project-defined links were found. Do not invent graph relations between these custom records and core entities without adding a real link/migration and updating queries/contracts.

# Backend architecture

`medusa-config.ts` registers OTP auth, payment result, location, order cancellation, wallet top-up, loyalty plugin, and the custom Jibimo provider. PostgreSQL comes from `DATABASE_URL`; CORS/secrets are environment-driven.

The File Module uses MinIO through the server-only `MINIO_ENDPOINT`, credentials, fixed bucket, region, and path-style S3 configuration. `MINIO_FILE_URL` is separately the absolute public storefront base ending `/media/commerce`; it is not an S3 or presigning endpoint. Production edge ownership is documented by the storefront [service-routing contract](../../../storefront/docs/platform/service-routing.md).

- `src/api`: filesystem routes plus central middleware. Custom store routes cover OTP, locations, wallet, wallet checkout/top-up, cancellation, and payment results; public routes cover Jibimo mock/callback.
- `src/workflows`: store-credit cart completion and cancellation-to-wallet orchestration.
- `src/modules`: MedusaService-backed custom models/services, OTP logic, and payment provider/completion logic.
- `src/migration-scripts`: initial commerce seed; module-local `migrations` evolve custom tables.
- `src/admin`, `src/jobs`, `src/links`, `src/subscribers`: only templates/README/i18n scaffolding were found, not project behavior.

Medusa core is authoritative for carts, orders, payment collections/sessions/payments/captures, fulfillment, regions, products, inventory, and customers. Loyalty plugin is authoritative for store-credit accounts/transactions. Custom models record OTP challenges, locations, payment-result projection, wallet top-up attempts, and cancellation audits.

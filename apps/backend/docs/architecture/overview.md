# Backend architecture

`medusa-config.ts` registers six domain modules, the loyalty plugin, and the Jibimo and conditionally enabled SEP payment providers. See the [module inventory](../modules/alignment.md). PostgreSQL comes from `DATABASE_URL`; CORS/secrets are environment-driven.

The File Module uses MinIO through the server-only `MINIO_ENDPOINT`, credentials, fixed bucket, region, and path-style S3 configuration. `MINIO_FILE_URL` is separately the absolute public storefront base ending `/media/commerce`; it is not an S3 or presigning endpoint. Production edge ownership is documented by the storefront [service-routing contract](../../../storefront/docs/platform/service-routing.md).

- `src/api`: filesystem routes plus central middleware. Custom store routes cover OTP, locations, wallet, wallet checkout/top-up, cancellation, and payment results; public routes cover Jibimo mock/callback.
- `src/workflows`: store-credit cart completion and cancellation-to-wallet orchestration.
- `src/modules`: MedusaService-backed custom models/services, OTP logic, and payment provider/completion logic.
- `src/migration-scripts`: only true release-specific data migrations; module-local `migrations` evolve custom tables. Environment bootstrap lives in `src/scripts/seeds` and runs only through explicit seed commands.
- `src/jobs` schedules SEP checkout and wallet top-up reconciliation through separate flows.

Medusa core is authoritative for carts, orders, payment collections/sessions/payments/captures, fulfillment, regions, products, inventory, and customers. Loyalty plugin is authoritative for store-credit accounts/transactions. Custom models record OTP challenges and verification attempts, locations, checkout admission and SEP evidence, payment-result projections, wallet top-ups, and cancellation audits.

OTP generation, hashes, TTL, limits, verification, consumption, customer identity, and JWT creation remain in `otp-auth`. SMS is an outbound provider boundary: production uses the native-fetch Kavenegar Verify Lookup REST transport, while local/test uses the console provider. A partial unique database index permits one unconsumed challenge per phone, and consumption is a conditional database update, so concurrent requests cannot create multiple active codes or consume one code twice. The API key and complete provider URL are backend-only secrets; see the [production environment inventory](../../../../docs/deployment/environment-inventory.md).

# Backend environment cleanup

Use the repository's [production inventory](../../docs/deployment/environment-inventory.md) for runtime settings and [deployment policy](../../docs/deployment/policy.md) for production boundaries. This work simplifies configuration while preserving payment, OTP and operational behavior.

| Task | Change and acceptance |
| --- | --- |
| BE-ENV-01 · Remove unused payment settings | Confirm repository references and recorded external-consumer dependencies. Remove `PAYMENT_ENABLED_GATEWAYS` and `PAYMENT_DEBUG_LOG` from the backend template. Remove `JIBIMO_REDIRECT_METHOD` and the unused legacy provider option/type after confirming request and redirect behavior. Remove the unused failure redirect helper and `STOREFRONT_PAYMENT_FAILURE_URL` references after verifying callers. Test legacy Mock checkout, wallet Mock and disabled provider behavior. |
| BE-ENV-02 · Fix OTP fixture configuration | Replace the ineffective `OTP_SMS_PROVIDER=disabled` in the SEP test app with `SMS_PROVIDER=disabled`. Verify fixture setup never selects an external SMS provider and ensure test environment overrides are isolated or restored. Update current documentation references. Retain the distinct OTP request and verification controls. |
| BE-ENV-03 · Canonical payment mode | Use `PAYMENT_PROVIDER_MODE` in the template and one shared resolver for Medusa registration and legacy payment consumers. Preserve explicit canonical precedence, the existing development behavior, and production rejection of Mock. Keep `JIBIMO_PROVIDER_MODE` as a compatibility fallback until external/local input migration is confirmed. Record removal criteria and avoid silently changing legacy-only deployments. Preserve `JIBIMO_MOCK_ENABLED` as its own switch. |
| BE-ENV-04 · Canonical storefront origin | Derive the payment result URL from `STOREFRONT_PUBLIC_ORIGIN` and the verified Storefront result route. Keep checkout and wallet callbacks, result parameters, and settlement independent. Preserve configured legacy result URLs and existing fallbacks for environments that have not migrated. Replace first-party defaults and test fixtures with the canonical origin after verifying the route. Deprecate `STOREFRONT_PAYMENT_RESULT_URL`, `PUBLIC_STOREFRONT_URL`, `STORE_FRONTEND_URL`, `FRONTEND_URL`, and the CORS-derived fallback for this purpose. Remove compatibility inputs only after consumer migration is verified. Keep `BACKEND_PUBLIC_URL` for backend-targeted Mock/Fixture URLs. Test origin validation and actual checkout/wallet browser redirects. |
| BE-ENV-05 · Inventory and rollout verification | Reconcile `BACKEND_PUBLIC_URL` documentation with the protected runtime generator and Compose. Document `DB_NAME` as Medusa CLI configuration. Document that OTP tunables and `ENABLE_API_DOCS` are read by the application but are not passed by the current production Compose. Preserve separate security secrets, CORS scopes, SEP order/wallet admission switches and operator permissions. Verify synthetic runtime and Compose output without exposing credentials. |

Execute BE-ENV-01 and BE-ENV-02 first, then BE-ENV-03/04 and BE-ENV-05. Inspect local env names without exposing values. Keep operator-managed env files intact and document any migration still needed. Record work and actual evidence in the implementation task and update the canonical flow/inventory documents. Regenerate OpenAPI from a running backend if the documented API behavior changes.

Run relevant backend unit tests, deployment preflight and routing contract checks, and the isolated SEP suites with Playwright, including legacy Mock flows and order/wallet result redirects. Verify test database `sep_integration_local` and Redis DB 15 before integration. Finish with `git diff --check`. Keep production configuration and live admission changes outside this implementation run.

## Implementation record

### Verification results (isolated)

- `pnpm --filter @petshop/backend test:unit`: passed (20 suites, 149 tests), covering `medusa-config`, `payment-jibimo` config/provider/redirects, `payment-sep`, `otp-auth` SMS provider and SEP fixture isolation (`applySepFixtureEnv`), and `wallet-top-up` config/workflows.
- `pnpm --filter @petshop/backend build`: passed (backend compiled cleanly; Medusa Admin frontend compiled cleanly).
- `bash scripts/deploy/application/test-preflight-contract.sh`: passed, including synthetic `scripts/deploy/application/runtime-env.mjs --render` and `docker compose -f compose.production.yml config` checks confirming `BACKEND_PUBLIC_URL`, `STOREFRONT_PUBLIC_ORIGIN`, `STOREFRONT_PAYMENT_RESULT_URL`, `PAYMENT_PROVIDER_MODE`, distinct CORS scopes, and non-forwarding of `DB_NAME`, `ENABLE_API_DOCS`, and `OTP_TTL_SECONDS`.
- `node scripts/deploy/application/tests/test-nginx-routing-contract.mjs`: passed.
- `node apps/storefront/scripts/test-same-origin-routing.mjs`: passed (5/5).
- Isolated preflight on `apps/backend/.env.test.local`: `SELECT current_database()` returned `sep_integration_local` and Redis DB 15 returned `PONG`.
- `pnpm --filter @petshop/backend test:integration:sep` (`NODE_ENV=test`, `SEP_TEST_PROVIDER=true`, `PAYMENT_PROVIDER_MODE=disabled`, `SEP_PROVIDER_MODE=disabled`, `SEP_STOREFRONT_PLAYWRIGHT_MODULE` enabled): passed all 4 suites / 69 tests (`sep-cancellation.spec.ts` 10/10; `sep-checkout.spec.ts` 44/44 including Playwright Storefront browser case and `STOREFRONT_PUBLIC_ORIGIN` callback redirect; `sep-ledger.spec.ts` 6/6 including legacy Mock checkout and Mock wallet top-up redirects and disabled 404 gating; `sep-wallet-top-up.spec.ts` 9/9 including legacy Mock top-up redirect, production denial, and Playwright Storefront browser case).
- `pnpm --filter @petshop/storefront fetch-openapi`: regenerated `apps/storefront/openapidoc.json` from a running isolated backend (`ENABLE_API_DOCS=true`) for the updated `/payment/gateways/jibimo/callback` 302 description.
- `git diff --check`: passed with zero whitespace or conflict-marker errors.

### Compatibility inputs retained and removal criteria

- **`JIBIMO_PROVIDER_MODE`:** Retained as a fallback in `apps/backend/src/modules/payment-jibimo/config.ts` (`paymentProviderMode`) when `PAYMENT_PROVIDER_MODE` is unset or blank. Remove only after confirming all local developer/operator `.env` files and external deployment inputs define `PAYMENT_PROVIDER_MODE` directly.
- **`STOREFRONT_PAYMENT_RESULT_URL`, `PUBLIC_STOREFRONT_URL`, `STORE_FRONTEND_URL`, `FRONTEND_URL`, and `STORE_CORS` redirect fallback:** Retained in `apps/backend/src/modules/payment-jibimo/completion/redirects.ts` (`resolveStorefrontPaymentResultUrl`) only when `STOREFRONT_PUBLIC_ORIGIN` is unset. Remove only after verifying every local, test, and production backend runtime supplies `STOREFRONT_PUBLIC_ORIGIN`.

### Remaining migration steps

- Update operator-managed local `apps/backend/.env` when convenient to replace legacy `JIBIMO_PROVIDER_MODE`, `JIBIMO_REDIRECT_METHOD`, `PAYMENT_ENABLED_GATEWAYS`, `PAYMENT_DEBUG_LOG`, and `STOREFRONT_PAYMENT_RESULT_URL` with canonical `PAYMENT_PROVIDER_MODE` and `STOREFRONT_PUBLIC_ORIGIN`.
- In a future cleanup after production rollout confirms `STOREFRONT_PUBLIC_ORIGIN` and `PAYMENT_PROVIDER_MODE` across all environments, remove `STOREFRONT_PAYMENT_RESULT_URL` from `redirects.ts`, and remove `JIBIMO_PROVIDER_MODE` fallback from `payment-jibimo/config.ts`.

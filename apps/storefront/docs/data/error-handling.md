# Error handling

Axios failures are normalized to `ApiError` with message, optional status/code, and raw details. Server SDK/data functions also use `medusaError`, and feature actions sometimes return typed `{data}`/`{error}` results. At the UI boundary, narrow `unknown`, prefer a safe API message when intended, and fall back to an i18next key.

| Situation | Feedback |
| --- | --- |
| Field validation | Inline field message associated with the input |
| Form/mutation recoverable failure | Inline `role="alert"` or Sonner toast, matching the surrounding feature |
| Successful mutation | Inline `role="status"` or success toast |
| Query loading/error/empty | Feature skeleton/error/empty state; expose retry when safe |
| Missing route entity | Server `notFound()` and nearest not-found file |
| Unauthenticated protected route | Server slot selection or redirect |
| Payment result | Dedicated status card from verified backend lookup; keep flow-specific logic separate |
| Unexpected route render failure | `Needs verification`; no `error.tsx` exists |

Orders cancellation uses Sonner and broad cache invalidation. Checkout uses localized inline errors. Neither is globally canonical; follow the owning flow. No cache optimistic rollback exists. If one is added, define `onMutate`, snapshot, rollback, and final invalidation together.

Do not display stack traces, Axios response objects, auth tokens, or sensitive backend details. Do not turn unknown payment query parameters into success. Logging is sparse (`console.error` during static path generation); `Needs verification`: production logging/observability policy.

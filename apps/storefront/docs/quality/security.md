# Frontend security

- Never put secrets in `NEXT_PUBLIC_*`; publishable keys are public by design.
- Keep JWT/cart cookie access in server-only helpers. Cookies are HTTP-only, same-site strict, and secure in production.
- Frontend protected-route/action visibility is UX. Backend authentication, authorization, ownership, validation, and idempotency remain mandatory.
- Validate and normalize input on the frontend for UX, but never treat it as backend enforcement.
- Do not render raw HTML. No `dangerouslySetInnerHTML` use was found.
- Accept redirects only after validation; the OTP callback permits only relative single-slash paths.
- Validate any backend-provided redirect URL against the backend contract/trust policy before widening current behavior. `Needs verification`: allowed payment gateway hosts.
- Never log tokens, customer details, payment payloads, stack traces, or raw API error details.

Payment-result parameters select which backend lookup to perform; they are not proof of success. Online payment, wallet checkout, and wallet top-up use independent query/result identifiers and completion logic. Render success only from verified backend state. Preserve repeated-callback/action behavior and do not infer paid/completed state from a redirect alone.

Axios uses credentials, locale, publishable key, and normalized errors. No frontend CSRF token mechanism was found; `Needs verification`: backend/session CSRF assumptions for cookie-authenticated mutations.

- source_spec: `_bmad-output/implementation-artifacts/spec-storefront-blog-article-detail-visual-redesign.md`
  summary: Repair the storefront ESLint ESM import for `eslint-config-next/core-web-vitals` so lint and build linting can run.
  evidence: The configured storefront lint command fails before evaluating source files because Node cannot resolve the extensionless ESM import.
- source_spec: `_bmad-output/implementation-artifacts/spec-storefront-blog-article-detail-visual-redesign.md`
  summary: Resolve the existing conflicting dynamic segment names under `src/app/api/blog/articles` to permit local dev-server browser validation.
  evidence: Next dev aborts with `You cannot use different slug names for the same dynamic path ('articleId' !== 'articleSlug')` before serving `/blog`.
- source_spec: `_bmad-output/implementation-artifacts/spec-kavenegar-otp-delivery.md`
  summary: Make OTP consumption an atomic conditional update so concurrent valid verifications cannot both mint tokens.
  evidence: The pre-existing read-then-consume sequence can race; this feature preserves it but does not introduce it.

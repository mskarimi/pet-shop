---
name: typescript-best-practices
description: Apply when changing TypeScript, React props, API contracts, hooks, or data transformations in this storefront. Enforces safe, reusable types and requires TypeScript validation after changes.
user-invocable: false
metadata:
  source: microsoft/TypeScript and typescript-eslint/typescript-eslint official guidance
  adapted_for: @petshop/storefront
---

# TypeScript best practices

Apply to `apps/storefront` only. Trace types from the API/service boundary through query hooks to component props before changing a contract.

## Type safety

- Do not use `any`. Model known shapes with reusable types or interfaces located with the owning domain; keep API, query, and component types consistent.
- Do not use `as any`, `@ts-ignore`, or `unknown as Type` unless an unavoidable, documented boundary has been validated. Prefer a type guard, schema/shape validation, discriminated union, or a narrow assertion with a comment explaining the invariant.
- Do not hide or ignore TypeScript errors. Fix the type model or runtime handling instead.
- Represent nullable and optional values accurately. Narrow values before use and handle loading, absent, and error cases explicitly.
- Prefer `unknown` only at untrusted boundaries, then narrow it before application use. Do not broaden a type to silence an error.

## Maintainable contracts

- Reuse existing domain models and API response types where they exist; avoid duplicate local versions of the same shape.
- Type component props, hook inputs/results, callback contracts, and API transformations explicitly when inference does not make the contract clear.
- Preserve exact monetary, locale, and API nullability units/types; do not cast them into compatibility.

## Validate

After TypeScript changes, run `pnpm --filter @petshop/storefront exec tsc --noEmit` in addition to the narrowest relevant checks. The Next build intentionally ignores TypeScript build errors, so a successful build is not type validation. Run `git diff --check`.


# Definition of done

Apply the relevant checklist plus required validation.

## UI-only task

- Existing component/variant reused or extraction justified.
- Static Persian copy added through i18next; RTL and directional icons checked.
- Small phone, below/at `md`, custom `small`, and desktop checked.
- Loading, empty, error, long-text, and disabled states checked.
- Labels, keyboard, focus, contrast-independent status, and mobile-nav overlap checked.

## API/query task

- `openapidoc.json`, existing service, hook/options, backend behavior, units, and nullability inspected.
- Service/request/response types updated without `any`.
- Query-key factory reused; every detail/list/domain cache and server tag traced.
- Error, loading, enabled/retry, cancellation, and duplicate-request behavior handled.

## Form task

- Schema/manual validation choice matches complexity; defaults and normalization verified.
- Localized field/form/API errors and pending/disabled behavior complete.
- Success, failure, reset, reopen, cancel, and repeat-submit behavior checked.

## Route/page task

- Server/client ownership and serializable props reviewed.
- Parent layout, parallel slots, loading/not-found/error behavior, redirect, URL state, and metadata reviewed.
- Responsive behavior and prefetch/hydration or client fetching verified.

## Critical commerce task

- Backend source of truth, raw Rial/display Toman, and request input unit confirmed.
- Online payment, wallet checkout, and wallet top-up remain independent.
- Repeat action/callback, success, failure, cancel, pending, expired, and stale-cache scenarios checked.
- Cart/customer/order/wallet/payment invalidation and cookie/server tags traced.
- Frontend does not infer authorization, ownership, paid status, or completion.

## Required validation

- Run `pnpm --filter @petshop/storefront lint` for frontend code changes.
- Run `pnpm --filter @petshop/storefront build` when route/config/build behavior is affected; remember it ignores TS errors.
- No typecheck or storefront test script exists; state that explicitly. Run future tests only after a verified script is added.
- Run `git diff --check` and inspect `git diff` for scope, secrets, generated files, and unintended changes.
- For docs, verify paths, commands, relative links, and documentation-only scope.

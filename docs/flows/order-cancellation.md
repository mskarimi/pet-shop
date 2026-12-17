# Order cancellation to wallet

## Purpose and source of truth

Authenticated customers may cancel an eligible owned order and receive its refundable captured amount as loyalty store credit. Backend Medusa state and the `order_cancellation` audit are authoritative; frontend visibility is UX only.

## Preconditions

Order is owned, not canceled, pre-fulfillment, and has no fulfilled/shipped/delivered quantity or active fulfillment. Require a positive refundable amount from a matching wallet debit or captured Jibimo or SEP payment. SEP requires matching verified and applied payment evidence without a known dispute. Unpaid, mixed-source and unknown-source orders are ineligible. Refunds are issued as store credit without a gateway refund call.

## Preparation boundary

Use Medusa's native fulfillment workflow as the preparation boundary. Creating an active fulfillment through the Admin order flow closes customer cancellation. Opening the order or viewing shipment permission has no effect on eligibility. If the fulfillment is canceled, re-evaluate eligibility from current Medusa records. An active fulfillment, fulfilled, shipped or delivered quantities, an existing cancellation audit, or a financial blocker keeps customer cancellation unavailable. Use Medusa's existing order and fulfillment statuses throughout.

Fulfillment creation and customer cancellation recheck eligibility under the same order settlement lock. If cancellation commits first, fulfillment creation is denied. If fulfillment creation commits first, customer cancellation is denied. A pending cancellation settlement holds fulfillment until the outcome is resolved. For SEP, Shipment Permission is required before fulfillment creation and shipment. Eligible customer cancellation may proceed before the 24-hour inquiry. The Storefront shows the action only when the eligibility read returns true and refreshes eligibility after a rejected mutation.

## Happy path

1. POST `/store/orders/{id}/cancel-to-wallet` creates a pending unique audit.
2. Workflow calculates the verified refundable Rial amount and credits with `reference=order_cancellation`, `reference_id=order_cancellation_refund:{order_id}`.
3. It cancels through Medusa, writes refund metadata, and marks the audit completed.

## Failure, compensation, and idempotency

The eligibility read covers new cancellations. A repeat mutation may recover the same cancellation only from a matching original ledger entry. If the credit cannot be proven, keep the settlement held for review. If credit committed before cancellation or audit finalization failed, recover only the unfinished step under the order settlement lock. Use the unique cancellation ledger reference and the shared customer-and-currency wallet lock. Keep the credit distinct from verified unapplied-payment settlement. Keep an already scheduled SEP inquiry after cancellation for financial review only. If later authoritative evidence shows a SEP discrepancy after credit has committed, preserve the order cancellation and original credit and record the evidence for financial review. Do not issue another credit, automatically debit the wallet, reopen the order, or permit dispatch.

## Planned Medusa Admin cancellation for SEP orders

Use the existing **Cancel order** action on the Medusa order detail page. For SEP orders, route that action to the wallet cancellation dialog and use authenticated Admin eligibility and mutation endpoints at `/admin/orders/{id}/cancel-to-wallet`. The current native Admin cancel endpoint rejects SEP orders. Keep its guard in place, including for direct requests. Preserve the existing native action and endpoint behavior for non-SEP orders. Apply a version-controlled package patch to the pinned `@medusajs/dashboard` version (currently `2.16.0`) through the workspace package manager. Patch the native order detail action in the dashboard build used by Medusa. Verify that a clean install and production Admin build include the patch.

Super Admin has access by default. Selected admins require both the dedicated Medusa cancellation policy and permission to read the order. The backend enforces both permissions on every Admin eligibility and mutation request. Wallet adjustment and payment resolution permissions are independent. Resolve the beneficiary from the order on the server and derive the refund amount from existing captured payment evidence. Take the operator identity from the authenticated Admin session. Require a reason and record the actor type, actor ID and reason on the cancellation audit. Use the initiating actor for cancellation attribution. Preserve the original actor type, actor ID and reason across retries and recovery, including recovery by another admin or the customer. Use a forward migration for new audit fields and support existing audit rows.

Return one of four Admin settlement states for an eligible or previously tracked SEP cancellation:

- **Eligible for new cancellation** when the current order passes all settlement checks and has no existing cancellation audit.
- **Recoverable settlement** when the existing audit and matching ledger evidence allow safe continuation using the original reference. Resume only the unfinished step.
- **Completed settlement** when the canceled order and original credit are verified. Return the existing outcome on replay.
- **Requires review** when the audit, ledger, or order evidence cannot establish a safe continuation. Block financial actions and preserve the settlement hold.

Report ineligible orders as unavailable with a reason. Use the same **Cancel order** entry point for eligible, recoverable, completed and review-required SEP orders when the operator is authorized. Inside the dialog, show **Resume settlement** only for recoverable settlements and show the recorded result for completed settlements. For authorized admins, keep the same **Cancel order** entry point enabled after SEP cancellation and settlement complete so it opens that result in read-only mode. Show no confirmation, resume, or other settlement submission control in this mode. For ineligible or review-required orders, explain the state and disable settlement submission.

Show the eligible refund amount and currency before confirmation. Recheck SEP payment evidence and fulfillment state inside the shared settlement lock before crediting. Apply the same customer-path eligibility rules to Admin SEP cancellations, including cancellation before the 24-hour inquiry when eligible. A missing inventory reservation alone does not disqualify an otherwise eligible order. Preserve existing cancellation and inquiry follow-up rules. Refresh the order and eligibility after the action.

## Planned SEP payment display in Medusa Admin

Keep the original SEP capture and amount visible in the order's **Payments** section. Hide the native **Refund** action for `pp_sep_sep` payments regardless of cancellation state. Keep the server-side guard for direct refund requests. Preserve the native Refund behavior for other providers.

Show **Refunded to customer wallet** as a separate read-only result once the order cancellation audit is complete and its original credit is verified and correlated to the order and customer. Display the settled amount and currency from that credit. Keep the original capture status and amount. A canceled order, pending audit, or unverified credit cannot establish a completed wallet refund. Apply the same display to customer- and Admin-initiated settlements, including historical completed settlements with matching evidence.

## Planned Medusa Admin cancellation for wallet-paid orders

Extend the existing **Cancel order** action to fully wallet-paid orders. Before confirmation, show the refund amount and customer wallet destination, and require a cancellation reason. Super Admin has default access. Selected admins require order-read access and a dedicated Medusa policy for canceling wallet-paid orders. Enforce both permissions on the Admin read and mutation endpoints.

Resolve the beneficiary from the order and match the original checkout debit on the server. Reuse the current cancellation workflow, order settlement lock, wallet lock, and order cancellation ledger reference. Reject mixed-source or otherwise ineligible orders. Record the initiating Admin identity and reason in the audit. Preserve the original attribution during replay or recovery across Admin and customer paths. Verify the existing credit before resuming an incomplete settlement and route uncertain evidence to review.

Use the authoritative payment source resolved by the backend to route the existing **Cancel order** action. Resolve the source again on the server when processing a cancellation. Reject direct Admin requests to the native cancellation endpoint for fully wallet-paid orders. Require the authorized wallet settlement route so direct requests cannot bypass permission checks or credit settlement. Preserve the existing native SEP guard.

In the Admin order details, show a read-only **Refunded to customer wallet** entry in the **Payments** section for a verified completed wallet-paid cancellation. Display the exact credited amount and currency, including after reload and for historical cancellations with matching evidence. Render the entry even when there is no native payment row. Apply the same rule whether the customer or an admin initiated the cancellation.

The non-SEP parity requirements in the earlier SEP tasks apply to their implementation scope. ORDER-20 extends the same action specifically for wallet-paid orders. Preserve native cancellation for other payment methods and the existing SEP behavior.

## Prohibited

- Direct order status mutation, cancellation after fulfillment, mixed-source refund, or automatic retry after an existing credit.
- Treating frontend cancelability as authorization.

Related: [shipping](shipping.md), [money](../money-and-currency.md), [workflow guide](../../apps/backend/docs/workflows/overview.md).

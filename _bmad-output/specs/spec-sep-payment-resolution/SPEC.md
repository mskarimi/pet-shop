---
id: SPEC-sep-payment-resolution
companions:
  - state-machines.md
  - implementation-plan.md
  - provider-and-operator-decisions.md
  - readiness-review.md
  - delivery-sequence.md
  - final-recommendations.md
  - checkout-tasks.md
  - wallet-top-up-tasks.md
  - ../../project-context.md
  - ../../../docs/flows/online-payment.md
  - ../../../docs/flows/wallet-topup.md
  - ../../implementation-artifacts/spec-sep-payment-gateway.md
sources: []
---

# SEP payment resolution for orders and wallet top-ups

## Why

Production issued a wallet payment link and later stopped checking it while the attempt still blocked replacement. The customer returned to a pending result on each retry. Checkout code has a similar reservation path. Give customers a predictable retry path and operators a way to resolve ambiguous attempts.

## Capabilities

- **CAP-1** Schedule independent checkout and top-up reconciliation around provider outcomes. A matching callback makes the attempt eligible immediately. Without a callback, the first scheduled inquiry is due 11 minutes after issuance. Three inconclusive inquiry slots lead to operator review. Documented hard failures can escalate earlier.
- **CAP-2** Use the existing payment action in each storefront surface. Issuance redirects to the gateway. A repeat request during the wait shows the remaining time to the first scheduled check. Final unpaid closure enables the same action to request a new link.
- **CAP-3** Let an authorized Payments operator approve or reject an original checkout payment under review. Approval completes the existing checkout workflow once. Rejection releases the cart reservation only with matching final unpaid evidence.
- **CAP-4** Let an authorized Wallet Top-ups operator approve or reject the original top-up under review. Approval settles the original wallet credit once. Rejection closes that attempt and releases the customer-level block only with matching final unpaid evidence.
- **CAP-5** Recover safely from duplicates, delayed callbacks, interruption and deployment over existing data. The same attempt has one durable outcome and one financial effect even when scheduled work and operator decisions race.

## Constraints

- Use 10 minutes as the accepted link validity, based on the user’s verbal confirmation from Jibimo. For newly issued links, schedule the first fallback inquiry 11 minutes after the backend records successful issuance. No further confirmation is required for these scheduling values. It does not extend the validity or prove payment finality.
- Match gateway transaction ownership, exact integer Rial amount, lowercase `irr`, and the applicable terminal evidence. Callback is a signal to reconcile. Preserve the existing verification and persisted evidence requirements.
- Preserve separate checkout and wallet top-up workflows, storage, callbacks and Admin actions. Wallet checkout and the checkout shipment follow-up have separate lifecycles.
- Leave a live finality mapping disabled until the required provider evidence in [the state matrix](state-machines.md) is available.

## Non-goals

- Wallet checkout, mock payment behavior changes, shipment approval, refund policy changes, and production deployment during specification.
- Reusing stored live links, adding a replacement-link button, or adding a routine checking screen.

## Success signal

For each flow, a paid attempt completes once, a conclusively unpaid attempt permits one replacement, and an unresolved attempt produces one review case after exhausting its applicable budget, including the approved bank-error retry when due. A duplicate callback or Admin decision cannot create a second order, capture, or wallet credit.

## Approved unpaid closure rule

For both flows, an Inquiry started at or after +11 minutes from recorded successful issuance that matches the exact attempt and returns `status=0/state=0` closes the attempt as unpaid and allows replacement, subject to existing financial and ownership guards. Transport errors, mismatches, and state `99` follow the existing retry or review policy. Apply [the accepted scope](final-recommendations.md#accepted-scope-of-the-11-minute-unpaid-rule) for legacy records, operator rechecks and terminal matching. Production rollout remains outside scope.

The [approved bank-error rule](final-recommendations.md#approved-retry-for-bank-errors) allows one retry for HTTP 424 or provider states -4/-6 in both flows. Schedule a fresh Inquiry after 15 seconds, subject to longer provider backoff, even before +11 or after the third ordinary slot. A second qualifying error closes the eligible attempt as unpaid. A matching status=0/state=0 closes an eligible attempt only when Inquiry starts at or after +11 from recorded successful issuance. This boundary applies to ordinary Inquiry and the single bank-error retry. Before +11, matching 0/0 retains the hold. Apply the [final retry accounting and timing](final-recommendations.md#final-retry-accounting-and-timing) to preserve the fallback and deduplicate callbacks.

## Shared payment policy

Apply the [Verify slot and retry rules](final-recommendations.md#recovery-after-an-inconclusive-verify) to both payment flows.

At or after 30 minutes from the first eligible callback receipt, send an authenticated Inquiry for the original stored transaction instead of dispatching another Verify. If the application window expires after a matching Inquiry returns 99 and before Verify is dispatched, suppress the unsent Verify. Schedule the next eligible authenticated Inquiry for the same stored transaction through the existing queue, due time, provider backoff and remaining Inquiry budget. This boundary does not create an immediate call or allocate an additional slot. If the applicable budget is exhausted, retain the hold and route the attempt to review. A matching -7 closes the eligible attempt as unpaid. A matching status=1 with state 100 or 101 completes the original payment once. An inconclusive or conflicting result follows the existing review rules. A correlated state `-7` closes the eligible attempt as unpaid. A correlated `status=1/state_code=100/101` resumes the original financial completion exactly once. An inconclusive or conflicting result follows the existing review rules. Elapsed time alone does not close the attempt.

Use the first eligible callback receipt recorded by the backend as the start of the application Verify window. Persist it once under the original attempt lock. Replayed callbacks do not reset it. Callback data alone does not establish payment. When an authenticated, correlated Inquiry indicates that Verify is needed, dispatch it only before callback receipt plus 30 minutes. Without an eligible callback timestamp, keep the attempt in review if Verify is needed. The provider may enforce its own deadline from successful payment. Honor its final result and re-inquire after an ambiguous Verify.

Use the [Store issuance failure contract](final-recommendations.md#store-issuance-failure-contract) for both initiation endpoints.

A received link-issuance response must contain a usable trx and a valid payable URL before either flow can redirect. If trx is missing or invalid, fail local issuance, release the eligible attempt hold, withhold the URL, and return a retryable storefront error asking the customer to request a new link. Create no financial effect. If the issuance request times out, apply the same local failure outcome: return no redirect, release the eligible attempt hold without a financial effect, and ask the customer to request a new link. Replay of the original request does not issue a replacement. Show the same inline Persian storefront error in both flows, conveying “Could not redirect to the bank payment gateway. Please try again.” This applies equally to checkout and wallet top-up.

Apply the same gateway outcome classification, evidence requirements, retry timing and terminal decision rules to SEP checkout and SEP wallet top-up. Use the [provider outcome policy](final-recommendations.md#implementation-decisions) as the common reference. Checkout applies the resulting decision to its cart, order and capture. Wallet top-up applies it to its original top-up, customer hold and ledger credit. Preserve independent callbacks, workers and financial workflows.

## Recommended design

- Count three ordinary Inquiry slots, including ordinary callback-triggered Inquiry. Finish a slot after any required Verify. Schedule routine follow-ups after 15 seconds, subject to the +11 fallback boundary. Apply the bank-error retry schedule above, including the extra slot if the first qualifying error occurs on ordinary slot three. Duplicate callbacks and event deliveries cannot change payment state, add slots, reset deadlines or create another financial effect. See [callback replay requirements](final-recommendations.md#callback-replay-and-issuance-verification). Dispatch eligible callback work immediately.
- Require dedicated Admin permissions and authoritative paid or unpaid-closure evidence. Use [the eight recommendations and provider gates](final-recommendations.md) for escalation, evidence, concurrency, retry feedback and rollout.

## Open questions

- Provider evidence for outstanding live mappings, Verify timing, callback delivery, terminal limits, and historical or interrupted issuance records not covered by the approved failure rule.
- J1 is resolved for the approved +11 rule. J3 is resolved for the approved 100/101 closure mapping. J4 is resolved for the internal callback-based Verify deadline and does not require the provider payment-time field. Obtain J2 and J5–J7 as applicable before enabling their gated behavior. Confirm internal resolution permissions and verify legacy data handling through each backlog. See [the original decision register](implementation-plan.md#open-decisions) and [implementation readiness review](readiness-review.md).

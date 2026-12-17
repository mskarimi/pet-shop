import type { MedusaContainer } from "@medusajs/framework/types"
import { jibimoClient, liveSepConfig, liveSepEnabled } from "../../modules/payment-sep/jibimo-client"
import { SEP_VERIFY_WINDOW_MS, sepVerifyDeadline } from "../../modules/payment-sep/reconciliation-timing"
import { resolveSepTerminalLimiter } from "../../modules/payment-sep/terminal-limiter"
import { SEP_FOLLOW_UP_TIMEOUT_MS } from "../order/sep-follow-up-state"
import { reconcileSepFollowUp } from "../order/reconcile-sep-follow-up"
import { checkoutAdmissions } from "./admission"
import { reconcileSepPayment, type SepReconciliationAdapter } from "./reconcile-sep"

export function createLiveCheckoutSepAdapter(
  gateway: Pick<ReturnType<typeof jibimoClient>, "inquire" | "verify">,
  clock: () => Date = () => new Date(),
): SepReconciliationAdapter {
  return {
    inquire: (current) => current.gateway_transaction_id
      ? gateway.inquire(current.gateway_transaction_id, {
          priority: current.callback_received_at ? "callback" : "fallback",
          purpose: "checkout",
          deadlineAt: sepVerifyDeadline(current.callback_received_at) ?? current.next_check_at ?? clock(),
        })
      : Promise.resolve(null),
    verify: (trx, _requestedAt, verifyBefore) => gateway.verify(trx, {
      priority: "verify",
      purpose: "checkout",
      deadlineAt: verifyBefore ?? new Date(clock().getTime() + SEP_VERIFY_WINDOW_MS),
      beforeSend: verifyBefore ? () => clock().getTime() < verifyBefore.getTime() : undefined,
    }),
  }
}

export async function reconcileLiveSep(container: MedusaContainer, id: string, now: Date) {
  if (!liveSepEnabled()) return
  const attempt = await checkoutAdmissions(container).retrieveCheckoutAdmission(id)
  if (!attempt.gateway_expected_terminal) return
  const gateway = jibimoClient(liveSepConfig(), fetch, resolveSepTerminalLimiter(container))
  if (attempt.status === "applied") {
    await reconcileSepFollowUp(container, id, now, (trx) =>
      gateway.inquire(trx, {
        timeout: SEP_FOLLOW_UP_TIMEOUT_MS,
        priority: "follow_up",
        purpose: "follow_up",
        deadlineAt: attempt.next_check_at ?? attempt.follow_up_due_at ?? now,
      }),
    )
    return
  }
  await reconcileSepPayment(container, id, now, createLiveCheckoutSepAdapter(gateway), () => new Date())
}

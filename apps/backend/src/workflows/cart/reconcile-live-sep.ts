import type { MedusaContainer } from "@medusajs/framework/types"
import { jibimoClient, liveSepConfig, liveSepEnabled } from "../../modules/payment-sep/jibimo-client"
import { SEP_FOLLOW_UP_TIMEOUT_MS } from "../order/sep-follow-up-state"
import { reconcileSepFollowUp } from "../order/reconcile-sep-follow-up"
import { checkoutAdmissions } from "./admission"
import { reconcileSepPayment } from "./reconcile-sep"

export async function reconcileLiveSep(container: MedusaContainer, id: string, now: Date) {
  if (!liveSepEnabled()) return
  const attempt = await checkoutAdmissions(container).retrieveCheckoutAdmission(id)
  if (!attempt.gateway_expected_terminal) return
  const gateway = jibimoClient(liveSepConfig())
  if (attempt.status === "applied") {
    await reconcileSepFollowUp(container, id, now, (trx) => gateway.inquire(trx, SEP_FOLLOW_UP_TIMEOUT_MS))
    return
  }
  await reconcileSepPayment(container, id, now, {
    inquire: (current) => current.gateway_transaction_id
      ? gateway.inquire(current.gateway_transaction_id)
      : Promise.resolve(null),
    verify: gateway.verify,
  })
}

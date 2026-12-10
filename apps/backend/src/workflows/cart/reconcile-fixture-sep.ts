import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import { fixtureGateway, fixturePaymentLink, requireFixtureSep } from "../../modules/payment-sep/fixture-gateway"
import { reconcileSepFollowUp } from "../order/reconcile-sep-follow-up"
import { checkoutAdmissions } from "./admission"
import { reconcileSepPayment, type SepReconciliationAdapter } from "./reconcile-sep"

export { SEP_RETRY_LIMIT, signalSep } from "./reconcile-sep"

export async function reconcileFixtureSep(container: MedusaContainer, id: string, now: Date) {
  requireFixtureSep()
  const admissions = checkoutAdmissions(container)
  const attempt = await admissions.retrieveCheckoutAdmission(id)
  if (attempt.gateway_expected_terminal) return

  const gateway = fixtureGateway(admissions)
  function observe(transaction: Awaited<ReturnType<typeof gateway.inquire>>) {
    if (!transaction || transaction.attempt_id !== id) return null
    return {
      trx: transaction.id, amount: MathBN.convert(transaction.amount).toNumber(), terminal: null,
      status: transaction.verified_at ? 1 : 0, state: transaction.verified_at ? 100 : transaction.paid_at ? 99 : 0,
      paid_at: transaction.paid_at,
      bank_tracking_code: transaction.bank_tracking_code,
      original_request_closed: Boolean(transaction.closed_at && transaction.closed_at <= now),
      no_outstanding_payment: !transaction.paid_at && !transaction.verified_at,
    }
  }
  if (attempt.status === "applied") {
    await reconcileSepFollowUp(container, id, now, async (trx) => observe(await gateway.inquire(trx)))
    return
  }
  const adapter: SepReconciliationAdapter = {
    link: fixturePaymentLink,
    inquire: async (current) => observe(current.gateway_transaction_id
      ? await gateway.inquire(current.gateway_transaction_id)
      : await gateway.findByAttempt(id)),
    verify: async (trx, requestedAt) => observe(await gateway.verify(trx, requestedAt)),
  }
  await reconcileSepPayment(container, id, now, adapter)
}

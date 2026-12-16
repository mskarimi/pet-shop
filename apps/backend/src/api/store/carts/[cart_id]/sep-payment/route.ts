import {
  SEP_PAYMENT_ISSUANCE_FAILED_CODE,
  SEP_PAYMENT_ISSUANCE_FAILED_MESSAGE_FA,
} from "../../../../../modules/payment-sep/issuance-policy"
import { checkoutAdmissions } from "../../../../../workflows/cart/admission"
import { sepPaymentAttemptBlocked } from "../../../../../modules/payment-sep/retry-blocked"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { startSepWorkflow } from "../../../../../workflows/cart/start-fixture-sep"

type StartSepBody = { quote_revision?: string }

export async function POST(req: AuthenticatedMedusaRequest<StartSepBody>, res: MedusaResponse) {
  const { result } = await startSepWorkflow(req.scope).run({
    input: {
      cart_id: req.params.cart_id,
      customer_id: req.auth_context.actor_id,
      quote_revision: req.validatedBody?.quote_revision,
      cart_fields: req.queryConfig?.fields,
    },
  })
  res.setHeader("Cache-Control", "no-store")
  if (result.status === "issuance_failed") {
    res.status(502).json({
      code: SEP_PAYMENT_ISSUANCE_FAILED_CODE,
      message: SEP_PAYMENT_ISSUANCE_FAILED_MESSAGE_FA,
    })
    return
  }
  if (result.status === "quote_changed" && result.quote_conflict) {
    res.status(409).json(result.quote_conflict)
    return
  }
  if (result.status === "pending" && result.result_id) {
    const attempt = await checkoutAdmissions(req.scope).retrieveCheckoutAdmission(result.result_id)
    res.status(409).json(sepPaymentAttemptBlocked(attempt.id, attempt.status === "reserved" && attempt.next_check_at ? attempt.link_expires_at : null))
    return
  }
  res.json(result)
}

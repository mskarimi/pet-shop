import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PAYMENT_RESULT_MODULE } from "../../../../../modules/payment-result"
import PaymentResultService from "../../../../../modules/payment-result/service"
import { PAYMENT_RESULT_MESSAGES_FA, type PaymentResultStatus } from "../../../../../modules/payment-jibimo/status"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const resultId = req.params.result_id
  const service = req.scope.resolve<PaymentResultService>(PAYMENT_RESULT_MODULE)
  const [result] = await service.listPaymentResults({ id: resultId }, { take: 1 })

  if (!result) {
    res.status(404).json({ success: false, status: "unknown", message: PAYMENT_RESULT_MESSAGES_FA.unknown })
    return
  }

  const status = (result.status || "unknown") as PaymentResultStatus
  res.json({
    success: status === "success",
    status,
    message: PAYMENT_RESULT_MESSAGES_FA[status] ?? PAYMENT_RESULT_MESSAGES_FA.unknown,
    payment: {
      provider: result.provider,
      amount: result.amount,
      currency_code: result.currency_code,
      reference_id: result.reference_id,
      tracking_id: result.tracking_id,
      order_id: result.order_id,
    },
  })
}

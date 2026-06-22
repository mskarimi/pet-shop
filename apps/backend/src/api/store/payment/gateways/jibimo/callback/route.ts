import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService, PaymentSessionDTO } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { processPaymentWorkflow } from "@medusajs/medusa/core-flows"

import { PAYMENT_RESULT_MODULE } from "../../../../../../modules/payment-result"
import PaymentResultService from "../../../../../../modules/payment-result/service"
import { MockJibimoClient } from "../../../../../../modules/payment-jibimo/mock-client"
import type { JibimoPaymentStatus } from "../../../../../../modules/payment-jibimo/types"
import { JIBIMO_PAYMENT_PROVIDER_ID, toNumberAmount } from "../../../../../../modules/payment-jibimo/utils"

const allowedStatuses = new Set(["success", "failed", "canceled", "expired"])

const resultRedirectUrl = (resultId: string) => {
  const base = process.env.STOREFRONT_PAYMENT_RESULT_URL ?? "http://localhost:3000/checkout/payment-result"
  const url = new URL(base)
  url.searchParams.set("result_id", resultId)
  return url.toString()
}

const getOrderId = (workflowResult: unknown): string | null => {
  if (workflowResult && typeof workflowResult === "object" && "id" in workflowResult && typeof (workflowResult as { id?: unknown }).id === "string") {
    return (workflowResult as { id: string }).id
  }
  return null
}

const findSessionByTrx = async (payment: IPaymentModuleService, trx: string): Promise<PaymentSessionDTO | null> => {
  const sessions = await payment.listPaymentSessions(
    { provider_id: JIBIMO_PAYMENT_PROVIDER_ID },
    { take: 100, order: { created_at: "DESC" }, relations: ["payment_collection", "payment"] } as never
  )

  return sessions.find((session) => session.data?.trx === trx) ?? null
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const trx = typeof req.query.trx === "string" ? req.query.trx : ""
  const mockStatus = typeof req.query.mock_status === "string" ? req.query.mock_status : ""

  if (!trx || !trx.startsWith("mock_jibimo_trx_") || !allowedStatuses.has(mockStatus)) {
    res.status(400).json({ message: "اطلاعات بازگشت از درگاه پرداخت معتبر نیست." })
    return
  }

  const resultService = req.scope.resolve<PaymentResultService>(PAYMENT_RESULT_MODULE)
  const [existingResult] = await resultService.listPaymentResults({ trx }, { take: 1 })
  if (existingResult?.status === "success") {
    res.redirect(resultRedirectUrl(existingResult.id))
    return
  }

  const payment = req.scope.resolve<IPaymentModuleService>(Modules.PAYMENT)
  const session = await findSessionByTrx(payment, trx)
  if (!session) {
    res.status(404).json({ message: "اطلاعات پرداخت پیدا نشد." })
    return
  }

  const amount = toNumberAmount(session.amount)
  const client = new MockJibimoClient({ backendPublicUrl: process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000" })
  const verify = await client.verifyPayment({ trx, amount, mockStatus: mockStatus as JibimoPaymentStatus, alreadyVerified: existingResult?.status === "success" })

  let orderId = existingResult?.order_id ?? null
  if (verify.success && !orderId) {
    const { result } = await processPaymentWorkflow(req.scope).run({
      input: { action: "authorized", data: { session_id: session.id, amount } },
    })
    orderId = getOrderId(result)
  }

  await payment.updatePaymentSession({
    id: session.id,
    currency_code: session.currency_code,
    amount: session.amount,
    data: {
      ...session.data,
      verified_at: verify.success ? new Date().toISOString() : undefined,
      verify_status: verify.status,
      stateCode: verify.stateCode,
      reference_id: verify.referenceId,
      tracking_id: verify.trackingId,
    },
  })

  const payload = {
    provider: "jibimo",
    trx,
    status: verify.status,
    amount,
    currency_code: session.currency_code,
    reference_id: verify.referenceId ?? null,
    tracking_id: verify.trackingId ?? trx,
    order_id: orderId,
    payment_session_id: session.id,
    cart_id: typeof session.data?.cart_id === "string" ? session.data.cart_id : null,
    state_code: verify.stateCode,
    verified_at: verify.success ? new Date() : null,
  }

  const result = existingResult
    ? await resultService.updatePaymentResults({ id: existingResult.id, ...payload })
    : await resultService.createPaymentResults(payload)

  res.redirect(resultRedirectUrl(Array.isArray(result) ? result[0].id : result.id))
}

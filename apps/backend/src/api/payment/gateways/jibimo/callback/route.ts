import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { PAYMENT_RESULT_MODULE } from "../../../../../modules/payment-result"
import PaymentResultService from "../../../../../modules/payment-result/service"
import { completeVerifiedJibimoPaymentWorkflow } from "../../../../../workflows/cart/complete-verified-jibimo"
import { buildPaymentResultRedirectUrl } from "../../../../../modules/payment-jibimo/completion/redirects"
import { verifyMockJibimoPayment } from "../../../../../modules/payment-jibimo/completion/mock-verifier"
import { isMockPaymentEnabled } from "../../../../../modules/payment-jibimo/config"

const terminalFailureStatuses = new Set(["failed", "canceled", "expired"])

const resultEntity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

type PaymentResultPayload = {
  provider: string
  trx: string
  status: string
  amount: number
  currency_code: string
  reference_id: string | null
  tracking_id: string
  order_id: string | null
  payment_session_id: string
  cart_id: string
  state_code: number
  verified_at: Date | null
}

async function persistPaymentResult(
  resultService: PaymentResultService,
  trx: string,
  payload: PaymentResultPayload,
) {
  const [current] = await resultService.listPaymentResults({ trx }, { take: 1 })
  if (current) {
    if (current.order_id && current.status === "success") {
      return current
    }
    return resultEntity(await resultService.updatePaymentResults({ id: current.id, ...payload }))
  }

  try {
    return resultEntity(await resultService.createPaymentResults(payload))
  } catch (error) {
    const [raced] = await resultService.listPaymentResults({ trx }, { take: 1 })
    if (!raced) throw error
    if (raced.order_id && raced.status === "success") {
      return raced
    }
    if (!raced.order_id && payload.status === "success" && payload.order_id) {
      return resultEntity(await resultService.updatePaymentResults({ id: raced.id, ...payload }))
    }
    return raced
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!isMockPaymentEnabled()) {
    res.status(404).json({ message: "Not found" })
    return
  }
  const trx = typeof req.query.trx === "string" ? req.query.trx : ""
  const mockStatus = typeof req.query.mock_status === "string" ? req.query.mock_status : ""

  if (!trx || !trx.startsWith("mock_jibimo_trx_")) {
    res.status(400).json({ message: "اطلاعات بازگشت از درگاه پرداخت معتبر نیست." })
    return
  }

  const resultService = req.scope.resolve<PaymentResultService>(PAYMENT_RESULT_MODULE)
  const [existingResult] = await resultService.listPaymentResults({ trx }, { take: 1 })
  if (existingResult?.order_id && existingResult.status === "success" && mockStatus !== "success") {
    res.redirect(buildPaymentResultRedirectUrl(existingResult.id))
    return
  }

  if (existingResult && !existingResult.order_id && terminalFailureStatuses.has(existingResult.status) && mockStatus === "success") {
    res.redirect(buildPaymentResultRedirectUrl(existingResult.id))
    return
  }

  const payment = req.scope.resolve<IPaymentModuleService>(Modules.PAYMENT)

  let verified
  try {
    verified = await verifyMockJibimoPayment({
      payment,
      trx,
      mockStatus,
      alreadyCompleted: Boolean(existingResult?.order_id),
    })
  } catch (error) {
    res.status(400).json({ message: error instanceof Error ? error.message : "Invalid Jibimo callback" })
    return
  }

  const { verification, session } = verified
  const now = new Date()
  let orderId = existingResult?.order_id ?? null
  let status = verification.success ? "succeeded" : (verification.failureReason ?? "failed")

  if (verification.success) {
    try {
      const { result: completion } = await completeVerifiedJibimoPaymentWorkflow(req.scope).run({ input: verification })
      orderId = completion.orderId ?? orderId
      status = "success"
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : "Payment completion failed"
      req.scope.resolve("logger").error(message)
      status = "failed"
      verification.failureReason = message
    }
  }

  const latestSession = await payment.retrievePaymentSession(session.id).catch(() => session)

  await payment.updatePaymentSession({
    id: latestSession.id,
    currency_code: latestSession.currency_code,
    amount: latestSession.amount,
    data: {
      ...latestSession.data,
      verified_at: verification.success ? now.toISOString() : undefined,
      verify_status: verification.success ? "success" : verification.failureReason,
      reference_id: verification.providerReference,
      tracking_id: verification.transactionId,
      provider_reference: verification.providerReference,
      transaction_status: status,
      completed_order_id: orderId,
      updated_at: now.toISOString(),
    },
  })

  const payload = {
    provider: "jibimo",
    trx,
    status,
    amount: verification.amount,
    currency_code: verification.currencyCode,
    reference_id: verification.providerReference ?? null,
    tracking_id: verification.transactionId,
    order_id: orderId,
    payment_session_id: verification.paymentSessionId ?? session.id,
    cart_id: verification.cartId,
    state_code: verification.success ? 100 : -1,
    verified_at: verification.success ? now : null,
  }

  const result = await persistPaymentResult(resultService, trx, payload)

  res.redirect(buildPaymentResultRedirectUrl(result.id))
}

import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getAuthenticatedCustomerId } from "../../../wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../../modules/wallet-top-up/service"
import { MockJibimoClient } from "../../../../../modules/payment-jibimo/mock-client"
import { assertOnlinePaymentEnabled } from "../../../../../modules/payment-jibimo/config"

const backendUrl = () => (process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000").replace(/\/$/, "")
const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value
const walletTopUpReference = () => `wtu_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    assertOnlinePaymentEnabled()
  } catch {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "پرداخت آنلاین در حال حاضر در دسترس نیست.")
  }
  const customerId = getAuthenticatedCustomerId(req as any)
  const amount = Number((req.body as any)?.amount)
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ شارژ کیف پول باید عدد صحیح مثبت بر حسب ریال باشد.")
  }

  const logger = req.scope.resolve("logger")
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = entity(await topUpService.createWalletTopUps({
    customer_id: customerId,
    amount,
    currency_code: "irr",
    gateway: "jibimo",
    status: "pending",
    payment_reference: walletTopUpReference(),
  })) as any

  const returnUrl = `${backendUrl()}/payment/wallet/jibimo/callback`
  const jibimo = new MockJibimoClient({ backendPublicUrl: backendUrl() })
  const payment = await jibimo.requestPayment({
    amount,
    currencyCode: "irr",
    callbackUrl: returnUrl,
    reference: topUp.payment_reference,
    returnUrl,
    metadata: {
      purpose: "wallet_top_up",
      top_up_id: topUp.id,
      customer_id: customerId,
    },
  })

  const updated = entity(await topUpService.updateWalletTopUps({
    id: topUp.id,
    gateway_transaction_id: payment.trx,
    verification_metadata: {
      payment_url: payment.link,
      raw_request_result: payment.rawResponse,
    },
  })) as any

  logger.info(`Wallet top-up initiated: ${updated.id} amount=${amount} customer=${customerId}`)
  res.status(200).json({ top_up: updated, payment: { redirect_url: payment.link, trx: payment.trx } })
}

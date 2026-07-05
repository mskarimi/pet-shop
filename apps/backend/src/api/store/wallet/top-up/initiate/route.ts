import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { getAuthenticatedCustomerId } from "../../../wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../../modules/wallet-top-up/service"
import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../../../../modules/payment-jibimo/utils"

const backendUrl = () => (process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000").replace(/\/$/, "")
const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const amount = Number((req.body as any)?.amount)
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ شارژ کیف پول باید عدد صحیح مثبت بر حسب ریال باشد.")
  }

  const logger = req.scope.resolve("logger")
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const payment = req.scope.resolve<IPaymentModuleService>(Modules.PAYMENT)
  const topUp = entity(await topUpService.createWalletTopUps({
    customer_id: customerId,
    amount,
    currency_code: "irr",
    gateway: "jibimo",
    status: "pending",
    payment_reference: `wtu_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  })) as any

  const callbackUrl = `${backendUrl()}/store/wallet/top-up/jibimo/callback`
  const session = await (payment as any).createPaymentSession({
    provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
    currency_code: "irr",
    amount,
    data: {
      reference: topUp.payment_reference,
      return_url: callbackUrl,
      metadata: { purpose: "wallet_top_up", top_up_id: topUp.id, customer_id: customerId },
      top_up_id: topUp.id,
      customer_id: customerId,
    },
    context: { customer: { id: customerId } },
  } as any)

  const updated = entity(await topUpService.updateWalletTopUps({
    id: topUp.id,
    gateway_transaction_id: (session as any).data?.trx ?? session.id,
    verification_metadata: { payment_session_id: session.id, payment_url: (session as any).data?.payment_url },
  })) as any

  logger.info(`Wallet top-up initiated: ${updated.id} amount=${amount} customer=${customerId}`)
  res.status(200).json({ top_up: updated, payment: { redirect_url: (session as any).data?.payment_url ?? (session as any).data?.link, trx: (session as any).data?.trx } })
}

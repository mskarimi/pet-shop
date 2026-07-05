import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { STORE_CREDIT_MODULE } from "../../../../wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../../../modules/wallet-top-up/service"
import { findJibimoSessionByTrx, verifyMockJibimoPayment } from "../../../../../../modules/payment-jibimo/completion/mock-verifier"
import { toNumberAmount } from "../../../../../../modules/payment-jibimo/utils"

const processable = new Set(["pending", "processing"])
const terminalFailures = new Set(["failed", "cancelled", "canceled"])
const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

const findTopUp = async (service: WalletTopUpService, trx: string, reference?: string) => {
  if (reference) {
    const [byRef] = await service.listWalletTopUps({ payment_reference: reference }, { take: 1 })
    if (byRef) return byRef as any
  }
  const [byTrx] = await service.listWalletTopUps({ gateway_transaction_id: trx }, { take: 1 })
  return byTrx as any
}

async function handle(req: MedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve("logger")
  const trx = typeof req.query.trx === "string" ? req.query.trx : typeof (req.body as any)?.trx === "string" ? (req.body as any).trx : ""
  const mockStatus = typeof req.query.mock_status === "string" ? req.query.mock_status : typeof (req.body as any)?.mock_status === "string" ? (req.body as any).mock_status : ""
  if (!trx || !trx.startsWith("mock_jibimo_trx_")) throw new MedusaError(MedusaError.Types.INVALID_DATA, "اطلاعات بازگشت از درگاه پرداخت معتبر نیست.")

  const payment = req.scope.resolve<IPaymentModuleService>(Modules.PAYMENT)
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const session = await findJibimoSessionByTrx(payment, trx)
  const reference = typeof session?.data?.reference === "string" ? session.data.reference : undefined
  const topUp = await findTopUp(topUpService, trx, reference)
  if (!topUp) throw new MedusaError(MedusaError.Types.NOT_FOUND, "درخواست شارژ کیف پول یافت نشد.")

  if (topUp.status === "succeeded") {
    logger.info(`Duplicate succeeded wallet top-up callback ignored: ${topUp.id}`)
    res.status(200).json({ top_up: topUp, status: "succeeded" })
    return
  }
  if (terminalFailures.has(topUp.status)) {
    res.status(200).json({ top_up: topUp, status: topUp.status })
    return
  }

  await topUpService.updateWalletTopUps({ id: topUp.id, status: "processing" })
  const { verification } = await verifyMockJibimoPayment({ payment, trx, mockStatus, alreadyCompleted: false })
  const verifiedReference = verification.reference ?? reference ?? topUp.payment_reference
  const verifiedAmount = toNumberAmount(verification.amount ?? topUp.amount)
  const verifiedCurrency = (verification.currencyCode ?? topUp.currency_code)?.toLowerCase()

  if (!verification.success || verifiedReference !== topUp.payment_reference || verifiedAmount !== toNumberAmount(topUp.amount) || (verifiedCurrency && verifiedCurrency !== "irr")) {
    const reason = verification.failureReason ?? "verification_mismatch"
    const failed = entity(await topUpService.updateWalletTopUps({ id: topUp.id, status: mockStatus === "canceled" ? "cancelled" : "failed", failure_reason: reason, verification_metadata: verification as any }))
    logger.warn(`Wallet top-up verification failed: ${topUp.id} reason=${reason}`)
    res.status(200).json({ top_up: failed, status: (failed as any).status })
    return
  }

  const storeCredit = req.scope.resolve(STORE_CREDIT_MODULE) as any
  try {
    const accounts = await storeCredit.listStoreCreditAccounts({ customer_id: topUp.customer_id, currency_code: "irr" }, { take: 1 })
    const account = accounts[0] ?? await storeCredit.createStoreCreditAccounts({ customer_id: topUp.customer_id, currency_code: "irr" })
    const txs = await storeCredit.creditAccounts([{ account_id: account.id, amount: topUp.amount, note: "Wallet top-up via Jibimo", reference: "wallet_top_up", reference_id: topUp.id }])
    const tx = txs[0]
    const completed = entity(await topUpService.updateWalletTopUps({ id: topUp.id, status: "succeeded", store_credit_account_id: account.id, store_credit_transaction_id: tx?.id, verification_metadata: verification as any, processed_at: new Date() }))
    logger.info(`Wallet top-up credited: ${topUp.id} amount=${topUp.amount} tx=${tx?.id}`)
    res.status(200).json({ top_up: completed, status: "succeeded" })
  } catch (e: any) {
    logger.error(`Wallet top-up credit failed: ${topUp.id} ${e?.message ?? e}`)
    await topUpService.updateWalletTopUps({ id: topUp.id, status: "failed", failure_reason: e?.message ?? "wallet_credit_failed", verification_metadata: verification as any })
    throw e
  }
}

export const GET = handle
export const POST = handle

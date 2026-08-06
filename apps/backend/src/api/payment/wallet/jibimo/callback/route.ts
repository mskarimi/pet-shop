import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { STORE_CREDIT_MODULE } from "../../../../store/wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../../modules/wallet-top-up/service"
import { MockJibimoClient } from "../../../../../modules/payment-jibimo/mock-client"
import { buildWalletTopUpResultRedirectUrl, type WalletTopUpRedirectStatus } from "../../../../../modules/payment-jibimo/completion/redirects"
import { toNumberAmount } from "../../../../../modules/payment-jibimo/utils"
import { isMockPaymentEnabled } from "../../../../../modules/payment-jibimo/config"

const terminalFailures = new Set(["failed", "cancelled", "canceled"])
const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

const redirect = (res: MedusaResponse, input: { status: WalletTopUpRedirectStatus, topUpId?: string | null, reference?: string | null }) => {
  res.redirect(buildWalletTopUpResultRedirectUrl(input))
}

const topUpRedirectStatus = (status?: string): WalletTopUpRedirectStatus => status === "succeeded" ? "success" : status === "cancelled" || status === "canceled" ? "cancelled" : "failed"

const findTopUp = async (service: WalletTopUpService, input: { trx?: string, reference?: string }) => {
  if (input.reference) {
    const [byReference] = await service.listWalletTopUps({ payment_reference: input.reference }, { take: 1 })
    if (byReference) return byReference as any
  }

  if (input.trx) {
    const [byTrx] = await service.listWalletTopUps({ gateway_transaction_id: input.trx }, { take: 1 })
    if (byTrx) return byTrx as any
  }

  return null
}

async function handle(req: MedusaRequest, res: MedusaResponse) {
  if (!isMockPaymentEnabled()) {
    res.status(404).json({ message: "Not found" })
    return
  }
  const logger = req.scope.resolve("logger")
  const body = (req.body ?? {}) as Record<string, unknown>
  const trx = typeof req.query.trx === "string" ? req.query.trx : typeof req.query.transaction_id === "string" ? req.query.transaction_id : typeof body.trx === "string" ? body.trx : typeof body.transaction_id === "string" ? body.transaction_id : ""
  const reference = typeof req.query.reference === "string" ? req.query.reference : typeof req.query.payment_reference === "string" ? req.query.payment_reference : typeof body.reference === "string" ? body.reference : typeof body.payment_reference === "string" ? body.payment_reference : ""
  const mockStatus = typeof req.query.mock_status === "string" ? req.query.mock_status : typeof req.query.status === "string" ? req.query.status : typeof body.mock_status === "string" ? body.mock_status : typeof body.status === "string" ? body.status : ""
  if (!trx || !trx.startsWith("mock_jibimo_trx_")) {
    redirect(res, { status: "failed", reference })
    return
  }

  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await findTopUp(topUpService, { trx, reference })
  if (!topUp) {
    logger.warn(`Wallet top-up callback missing top-up: trx=${trx} reference=${reference}`)
    redirect(res, { status: "failed", reference })
    return
  }

  if (topUp.status === "succeeded") {
    logger.info(`Duplicate succeeded wallet top-up callback ignored: ${topUp.id}`)
    redirect(res, { status: "success", topUpId: topUp.id, reference: topUp.payment_reference })
    return
  }
  if (terminalFailures.has(topUp.status)) {
    redirect(res, { status: topUpRedirectStatus(topUp.status), topUpId: topUp.id, reference: topUp.payment_reference })
    return
  }

  await topUpService.updateWalletTopUps({ id: topUp.id, status: "processing" })
  const jibimo = new MockJibimoClient({ backendPublicUrl: process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000" })
  const verification = await jibimo.verifyPayment({
    trx,
    amount: toNumberAmount(topUp.amount),
    mockStatus: mockStatus as any,
    reference: topUp.payment_reference,
    currencyCode: topUp.currency_code,
    metadata: { purpose: "wallet_top_up", top_up_id: topUp.id, customer_id: topUp.customer_id },
  })
  const verifiedReference = verification.reference ?? topUp.payment_reference
  const verifiedAmount = toNumberAmount(verification.amount ?? topUp.amount)
  const verifiedCurrency = (verification.currencyCode ?? topUp.currency_code)?.toLowerCase()

  if (!verification.success || verifiedReference !== topUp.payment_reference || verifiedAmount !== toNumberAmount(topUp.amount) || (verifiedCurrency && verifiedCurrency !== "irr")) {
    const reason = verification.status === "canceled" ? "payment_canceled" : verification.status === "failed" ? "payment_failed" : "verification_mismatch"
    const failed = entity(await topUpService.updateWalletTopUps({ id: topUp.id, status: verification.status === "canceled" ? "cancelled" : "failed", failure_reason: reason, verification_metadata: verification as any }))
    logger.warn(`Wallet top-up verification failed: ${topUp.id} reason=${reason}`)
    redirect(res, { status: topUpRedirectStatus((failed as any).status), topUpId: (failed as any).id, reference: (failed as any).payment_reference })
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
    redirect(res, { status: "success", topUpId: (completed as any).id, reference: (completed as any).payment_reference })
  } catch (e: any) {
    logger.error(`Wallet top-up credit failed: ${topUp.id} ${e?.message ?? e}`)
    const failed = entity(await topUpService.updateWalletTopUps({ id: topUp.id, status: "failed", failure_reason: e?.message ?? "wallet_credit_failed", verification_metadata: verification as any }))
    redirect(res, { status: "failed", topUpId: (failed as any).id, reference: (failed as any).payment_reference })
  }
}

export const GET = handle

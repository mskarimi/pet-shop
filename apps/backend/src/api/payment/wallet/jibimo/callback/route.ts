import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { buildWalletTopUpResultRedirectUrl, type WalletTopUpRedirectStatus } from "../../../../../modules/payment-jibimo/completion/redirects"
import { isMockWalletTopUpEnabled } from "../../../../../modules/payment-jibimo/config"
import { completeMockWalletTopUp } from "../../../../../workflows/wallet/complete-mock-top-up"

function param(req: MedusaRequest, keys: string[]) {
  const body = req.body as Record<string, unknown> | undefined
  for (const key of keys) {
    const value = req.query[key] ?? body?.[key]
    if (typeof value === "string") return value
  }
  return ""
}

async function handle(req: MedusaRequest, res: MedusaResponse) {
  if (!isMockWalletTopUpEnabled()) {
    res.status(404).json({ message: "Not found" })
    return
  }
  const trx = param(req, ["trx", "transaction_id"])
  const reference = param(req, ["reference", "payment_reference"])
  const mockStatus = param(req, ["mock_status", "status"])
  const topUp = trx.startsWith("mock_jibimo_trx_")
    ? await completeMockWalletTopUp(req.scope, { trx, reference, mockStatus })
    : null
  const status: WalletTopUpRedirectStatus = !topUp || topUp.status === "failed" ? "failed"
    : topUp.status === "succeeded" ? "success"
    : ["cancelled", "canceled"].includes(topUp.status) ? "cancelled" : "pending"
  res.redirect(buildWalletTopUpResultRedirectUrl({
    status, topUpId: topUp?.id, reference: topUp?.payment_reference,
  }))
}

export const GET = handle

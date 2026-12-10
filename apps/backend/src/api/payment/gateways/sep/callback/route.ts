import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { fixtureSepEnabled, SEP_FIXTURE_TRX } from "../../../../../modules/payment-sep/fixture-gateway"
import { signalSep } from "../../../../../workflows/cart/reconcile-fixture-sep"

import { liveSepEnabled, requireSepStorefrontOrigin, SEP_TRANSACTION_ID } from "../../../../../modules/payment-sep/jibimo-client"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const fixture = fixtureSepEnabled()
  if (!fixture && !liveSepEnabled()) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP is unavailable")
  const trx = req.query.trx
  if (typeof trx !== "string" || !(fixture ? SEP_FIXTURE_TRX : SEP_TRANSACTION_ID).test(trx)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid SEP transaction")
  }
  const id = await signalSep(req.scope, trx, fixture)
  if (!id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP transaction was not found")
  res.setHeader("Cache-Control", "no-store")
  const result = fixture
    ? new URL(process.env.STOREFRONT_PAYMENT_RESULT_URL ?? "http://localhost:3000/payment-result")
    : new URL("/payment-result", requireSepStorefrontOrigin())
  result.search = ""
  result.searchParams.set("result_id", id)
  res.redirect(result.toString())
}

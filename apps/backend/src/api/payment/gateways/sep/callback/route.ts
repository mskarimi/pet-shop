import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { resolveStorefrontPaymentResultUrl } from "../../../../../modules/payment-jibimo/completion/redirects"
import { fixtureSepEnabled, SEP_FIXTURE_TRX } from "../../../../../modules/payment-sep/fixture-gateway"
import { signalSep } from "../../../../../workflows/cart/reconcile-fixture-sep"

import {
  liveSepEnabled,
  requireSepStorefrontOrigin,
  SEP_TRANSACTION_ID,
  STOREFRONT_PAYMENT_RESULT_PATH,
} from "../../../../../modules/payment-sep/jibimo-client"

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
    ? resolveStorefrontPaymentResultUrl({ forceCanonicalRoute: true })
    : new URL(STOREFRONT_PAYMENT_RESULT_PATH, requireSepStorefrontOrigin())
  result.search = ""
  result.searchParams.set("result_id", id)
  res.redirect(result.toString())
}

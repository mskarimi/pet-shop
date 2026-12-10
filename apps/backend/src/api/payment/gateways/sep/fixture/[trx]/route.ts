import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { fixtureGateway, requireFixtureSep, SEP_FIXTURE_TRX } from "../../../../../../modules/payment-sep/fixture-gateway"
import { checkoutAdmissions } from "../../../../../../workflows/cart/admission"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  requireFixtureSep()
  if (!SEP_FIXTURE_TRX.test(req.params.trx)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid SEP transaction")
  res.setHeader("Cache-Control", "no-store")
  res.type("html").send('<form method="post"><button type="submit">Pay with SEP fixture</button></form>')
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  requireFixtureSep()
  const trx = req.params.trx
  if (!SEP_FIXTURE_TRX.test(trx)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid SEP transaction")
  await fixtureGateway(checkoutAdmissions(req.scope)).pay(trx)
  res.redirect(303, `/payment/gateways/sep/callback?trx=${encodeURIComponent(trx)}`)
}

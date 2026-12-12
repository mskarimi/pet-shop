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
  const admissions = checkoutAdmissions(req.scope)
  const claim = await admissions.findSepTransactionClaim("fixture", trx)
  if (claim && claim.purpose !== "checkout") throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP transaction was not found")
  await fixtureGateway(admissions).pay(trx)
  res.redirect(303, `/payment/gateways/sep/callback?trx=${encodeURIComponent(trx)}`)
}

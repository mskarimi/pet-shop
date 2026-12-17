import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { CHECKOUT_ADMISSION_MODULE } from "../../../../../../modules/checkout-admission"
import type CheckoutAdmissionService from "../../../../../../modules/checkout-admission/service"
import {
  fixtureGateway,
  requireFixtureSep,
  SEP_FIXTURE_TRX,
} from "../../../../../../modules/payment-sep/fixture-gateway"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  requireFixtureSep()
  const trx = req.params.trx
  if (!SEP_FIXTURE_TRX.test(trx)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid SEP transaction")
  }
  const admissions = req.scope.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const claim = await admissions.findSepTransactionClaim("fixture", trx)
  if (!claim || claim.purpose !== "wallet_top_up") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP wallet top-up transaction was not found")
  }
  res.setHeader("Cache-Control", "no-store")
  res.type("html").send(
    '<form method="post"><button type="submit">Pay wallet top-up with SEP fixture</button></form>' +
      '<form method="post" action="?action=cancel"><button type="submit">Cancel wallet top-up with SEP fixture</button></form>',
  )
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  requireFixtureSep()
  const trx = req.params.trx
  if (!SEP_FIXTURE_TRX.test(trx)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid SEP transaction")
  }
  const admissions = req.scope.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const claim = await admissions.findSepTransactionClaim("fixture", trx)
  if (!claim || claim.purpose !== "wallet_top_up") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP wallet top-up transaction was not found")
  }
  if (req.query.action === "cancel") {
    await fixtureGateway(admissions).cancel(trx)
  } else {
    await fixtureGateway(admissions).pay(trx)
  }
  res.redirect(303, `/payment/wallet/sep/callback?trx=${encodeURIComponent(trx)}`)
}

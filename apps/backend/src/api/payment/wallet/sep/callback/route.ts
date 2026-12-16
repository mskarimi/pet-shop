import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { resolveStorefrontPaymentResultUrl } from "../../../../../modules/payment-jibimo/completion/redirects"
import { fixtureSepEnabled, SEP_FIXTURE_TRX } from "../../../../../modules/payment-sep/fixture-gateway"
import {
  liveSepEnabled,
  requireSepStorefrontOrigin,
  SEP_TRANSACTION_ID,
  STOREFRONT_PAYMENT_RESULT_PATH,
} from "../../../../../modules/payment-sep/jibimo-client"
import { signalWalletSepTopUp } from "../../../../../workflows/wallet/reconcile-sep-top-up"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const fixture = fixtureSepEnabled()
  if (!fixture && !liveSepEnabled()) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP wallet top-up is unavailable")
  }

  const trx = req.query.trx
  if (typeof trx !== "string" || !(fixture ? SEP_FIXTURE_TRX : SEP_TRANSACTION_ID).test(trx)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid SEP transaction")
  }

  const signal = await signalWalletSepTopUp(req.scope, trx, fixture)
  if (!signal) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP wallet top-up transaction was not found")
  }

  if (signal.dispatch) {
    try {
      await req.scope.resolve(Modules.EVENT_BUS).emit({
        name: "sep.wallet-top-up.callback-received", data: { id: signal.id, fixture },
      })
    } catch {
      req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn("SEP wallet callback dispatch failed; reconciliation remains scheduled.")
    }
  }
  res.setHeader("Cache-Control", "no-store")
  const result = fixture
    ? resolveStorefrontPaymentResultUrl({ forceCanonicalRoute: true })
    : new URL(STOREFRONT_PAYMENT_RESULT_PATH, requireSepStorefrontOrigin())
  result.search = ""
  result.searchParams.set("type", "wallet_top_up")
  result.searchParams.set("top_up_id", signal.id)
  res.redirect(result.toString())
}

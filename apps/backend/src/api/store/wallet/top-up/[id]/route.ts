import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { WALLET_TOP_UP_MODULE } from "../../../../../modules/wallet-top-up"
import { projectStoreWalletTopUp } from "../../../../../modules/wallet-top-up/projection"
import type WalletTopUpService from "../../../../../modules/wallet-top-up/service"
import { getAuthenticatedCustomerId } from "../../../wallet-helpers"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as unknown as { auth_context?: { actor_id?: string } })
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await topUpService.retrieveWalletTopUp(req.params.id)
  if (topUp.customer_id !== customerId) {
    res.setHeader("Cache-Control", "no-store")
    res.status(403).json({ message: "این شارژ کیف پول متعلق به مشتری وارد شده نیست." })
    return
  }
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ top_up: projectStoreWalletTopUp(topUp) })
}

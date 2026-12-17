import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { WALLET_TOP_UP_MODULE } from "../../../../modules/wallet-top-up"
import { projectStoreWalletTopUp } from "../../../../modules/wallet-top-up/projection"
import type WalletTopUpService from "../../../../modules/wallet-top-up/service"
import { getAuthenticatedCustomerId } from "../../wallet-helpers"

export const STORE_WALLET_TOP_UP_HISTORY_LIMIT = 50

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as unknown as { auth_context?: { actor_id?: string } })
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUps = await topUpService.listWalletTopUps(
    { customer_id: customerId },
    {
      take: STORE_WALLET_TOP_UP_HISTORY_LIMIT,
      order: { created_at: "DESC", id: "DESC" },
    } as Record<string, unknown>,
  )
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ top_ups: topUps.map(projectStoreWalletTopUp) })
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { WALLET_TOP_UP_MODULE } from "../../../../modules/wallet-top-up"
import { projectStoreWalletTopUp } from "../../../../modules/wallet-top-up/projection"
import type WalletTopUpService from "../../../../modules/wallet-top-up/service"
import { getAuthenticatedCustomerId } from "../../wallet-helpers"
import type { StoreGetWalletTopUps } from "./validators"

export async function GET(
  req: MedusaRequest<StoreGetWalletTopUps>,
  res: MedusaResponse,
) {
  const customerId = getAuthenticatedCustomerId(
    req as unknown as { auth_context?: { actor_id?: string } },
  )
  const { limit, offset } = req.validatedQuery as StoreGetWalletTopUps
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const [topUps, count] = await topUpService.listAndCountWalletTopUps(
    { customer_id: customerId },
    {
      skip: offset,
      take: limit,
      order: { created_at: "DESC", id: "DESC" },
    } as Record<string, unknown>,
  )
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({
    top_ups: topUps.map(projectStoreWalletTopUp),
    count,
    limit,
    offset,
  })
}

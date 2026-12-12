import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { walletTopUpMethods } from "../../../../../modules/wallet-top-up/config"
import { getAuthenticatedCustomerId, listWalletAccounts, normalizeWallet } from "../../../wallet-helpers"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as unknown as { auth_context?: { actor_id?: string } })
  const accounts = await listWalletAccounts(req.scope, customerId)

  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({
    wallet: normalizeWallet(accounts),
    top_up: {
      methods: walletTopUpMethods(),
    },
  })
}

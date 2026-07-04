import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getAuthenticatedCustomerId, listWalletAccounts, normalizeWallet } from "../../../wallet-helpers"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const accounts = await listWalletAccounts(req.scope, customerId)

  res.status(200).json({ wallet: normalizeWallet(accounts) })
}

import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  adminWalletTopUpListQuery,
  listAdminWalletTopUps,
  type AdminWalletTopUpItem,
  type AdminWalletTopUpsResponse,
} from "../../../workflows/wallet/admin-wallet-top-up-read"

export type { AdminWalletTopUpItem, AdminWalletTopUpsResponse }

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const query = adminWalletTopUpListQuery.safeParse(req.query)
  if (!query.success) {
    return res.status(400).json({ message: "Invalid wallet top-up query parameters." })
  }
  return res.json(
    await listAdminWalletTopUps(
      req.scope,
      req.auth_context.actor_id,
      query.data,
      req.auth_context.actor_type,
    ),
  )
}

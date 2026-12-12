import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { isWalletAdjustmentOperator } from "../../../../../modules/wallet-top-up/config"
import {
  openWalletTopUpDiscrepancyInput,
  openWalletTopUpDiscrepancyReview,
} from "../../../../../workflows/wallet/discrepancy-review"

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context.actor_id
  if (!isWalletAdjustmentOperator(actorId)) {
    return res.status(403).json({ message: "Wallet financial adjustment permission required." })
  }

  const parsed = openWalletTopUpDiscrepancyInput.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid discrepancy review request." })
  }

  const review = await openWalletTopUpDiscrepancyReview(req.scope, {
    top_up_id: req.params.id,
    ...parsed.data,
  })
  res.setHeader("Cache-Control", "no-store")
  return res.status(200).json({ review })
}

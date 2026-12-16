import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  resolveWalletTopUpAdjustmentPermissions,
  WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
} from "../../../../../../../modules/wallet-top-up/adjustment-permissions"
import {
  resolveWalletTopUpDiscrepancyInput,
  resolveWalletTopUpDiscrepancyReview,
} from "../../../../../../../workflows/wallet/discrepancy-review"

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actorId = req.auth_context.actor_id
  const permissions = await resolveWalletTopUpAdjustmentPermissions(
    req.scope,
    actorId,
    req.auth_context.actor_type,
  )
  if (!permissions.can_adjust) {
    return res.status(403).json({ message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE })
  }

  const parsed = resolveWalletTopUpDiscrepancyInput.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid discrepancy resolution payload." })
  }

  const result = await resolveWalletTopUpDiscrepancyReview(req.scope, {
    top_up_id: req.params.id,
    review_id: req.params.review_id,
    operator_id: actorId,
    ...parsed.data,
  })
  res.setHeader("Cache-Control", "no-store")
  return res.status(200).json(result)
}

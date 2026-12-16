import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { SepResolutionInput } from "../../../../../modules/payment-sep/operator-resolution"
import {
  resolveWalletTopUpResolutionPermissions,
  WALLET_APPROVE_PERMISSION_MESSAGE,
  WALLET_RESOLUTION_PERMISSION_MESSAGE,
} from "../../../../../modules/wallet-top-up/resolution-permissions"
import {
  getWalletSepResolutionEligibility,
  resolveOriginalWalletSep,
} from "../../../../../workflows/wallet/resolve-original-sep"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const permissions = await resolveWalletTopUpResolutionPermissions(
    req.scope,
    req.auth_context.actor_id,
    req.auth_context.actor_type,
  )
  return res.json(await getWalletSepResolutionEligibility(req.scope, req.params.id, permissions))
}

export async function POST(req: AuthenticatedMedusaRequest<SepResolutionInput>, res: MedusaResponse) {
  const actor = req.auth_context.actor_id
  const permissions = await resolveWalletTopUpResolutionPermissions(
    req.scope,
    actor,
    req.auth_context.actor_type,
  )
  if (req.validatedBody.action === "approve") {
    if (!permissions.can_approve) {
      return res.status(403).json({ message: WALLET_APPROVE_PERMISSION_MESSAGE })
    }
  } else if (!permissions.can_recheck_and_mark_unpaid) {
    return res.status(403).json({ message: WALLET_RESOLUTION_PERMISSION_MESSAGE })
  }
  res.setHeader("Cache-Control", "no-store")
  const result = await resolveOriginalWalletSep(req.scope, req.params.id, actor, req.validatedBody)
  if ("recheck" in result) return res.json(result.recheck)
  return res.status(204).send()
}

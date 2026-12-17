import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  ORDER_CANCELLATION_SEP_PERMISSION_MESSAGE,
  resolveOrderCancellationSepPermissions,
} from "../../../../../modules/order-cancellation/permissions"
import {
  adminCancelSepOrderToWallet,
  adminSepCancelToWalletEligibility,
} from "../../../../../workflows/order-cancellation"
import type { AdminCancelOrderToWalletInput } from "./validators"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const permissions = await resolveOrderCancellationSepPermissions(
    req.scope,
    req.auth_context.actor_id,
    req.auth_context.actor_type,
  )
  if (!permissions.allowed) {
    return res.status(403).json({
      type: "forbidden",
      message: ORDER_CANCELLATION_SEP_PERMISSION_MESSAGE,
    })
  }

  return res.status(200).json(await adminSepCancelToWalletEligibility(req.scope, req.params.id))
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminCancelOrderToWalletInput>,
  res: MedusaResponse,
) {
  res.setHeader("Cache-Control", "no-store")
  const permissions = await resolveOrderCancellationSepPermissions(
    req.scope,
    req.auth_context.actor_id,
    req.auth_context.actor_type,
  )
  if (!permissions.allowed) {
    return res.status(403).json({
      type: "forbidden",
      message: ORDER_CANCELLATION_SEP_PERMISSION_MESSAGE,
    })
  }

  const result = await adminCancelSepOrderToWallet(req.scope, {
    order_id: req.params.id,
    actor_id: req.auth_context.actor_id,
    reason: req.validatedBody?.reason,
  })
  return res.status(200).json({
    success: true,
    ...result,
  })
}

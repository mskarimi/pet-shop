import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  ORDER_READ_PERMISSION_MESSAGE,
  resolveAdminOrderCancellationPermissions,
} from "../../../../../modules/order-cancellation/permissions"
import {
  adminCancelOrderToWallet,
  adminCancelToWalletEligibility,
  OrderCancellationForbiddenError,
} from "../../../../../workflows/order-cancellation"
import type { AdminCancelOrderToWalletInput } from "./validators"

const MISSING_CANCEL_POLICY_MESSAGE =
  "Order read (order:read) and an applicable wallet cancellation policy (SEP or wallet-paid) are required."

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const permissions = await resolveAdminOrderCancellationPermissions(
    req.scope,
    req.auth_context.actor_id,
    req.auth_context.actor_type,
  )
  if (!permissions.can_read_order) {
    return res.status(403).json({
      type: "forbidden",
      message: ORDER_READ_PERMISSION_MESSAGE,
    })
  }
  if (!permissions.can_cancel_sep_order && !permissions.can_cancel_wallet_order) {
    return res.status(403).json({
      type: "forbidden",
      message: MISSING_CANCEL_POLICY_MESSAGE,
    })
  }

  try {
    return res
      .status(200)
      .json(await adminCancelToWalletEligibility(req.scope, req.params.id, permissions))
  } catch (error) {
    if (
      error instanceof OrderCancellationForbiddenError ||
      (MedusaError.isMedusaError(error) && error.type === MedusaError.Types.FORBIDDEN)
    ) {
      return res.status(403).json({
        type: "forbidden",
        message: error.message,
      })
    }
    throw error
  }
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminCancelOrderToWalletInput>,
  res: MedusaResponse,
) {
  res.setHeader("Cache-Control", "no-store")
  const permissions = await resolveAdminOrderCancellationPermissions(
    req.scope,
    req.auth_context.actor_id,
    req.auth_context.actor_type,
  )
  if (!permissions.can_read_order) {
    return res.status(403).json({
      type: "forbidden",
      message: ORDER_READ_PERMISSION_MESSAGE,
    })
  }
  if (!permissions.can_cancel_sep_order && !permissions.can_cancel_wallet_order) {
    return res.status(403).json({
      type: "forbidden",
      message: MISSING_CANCEL_POLICY_MESSAGE,
    })
  }

  try {
    const result = await adminCancelOrderToWallet(req.scope, {
      order_id: req.params.id,
      actor_id: req.auth_context.actor_id,
      reason: req.validatedBody?.reason,
      permissions,
    })
    return res.status(200).json({
      success: true,
      ...result,
    })
  } catch (error) {
    if (
      error instanceof OrderCancellationForbiddenError ||
      (MedusaError.isMedusaError(error) && error.type === MedusaError.Types.FORBIDDEN)
    ) {
      return res.status(403).json({
        type: "forbidden",
        message: error.message,
      })
    }
    throw error
  }
}

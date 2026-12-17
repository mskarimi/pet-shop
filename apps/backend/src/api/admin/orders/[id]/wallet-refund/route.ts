import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  ORDER_READ_PERMISSION_MESSAGE,
  resolveOrderReadPermission,
} from "../../../../../modules/order-cancellation/permissions"
import { adminOrderWalletRefund } from "../../../../../workflows/order-cancellation"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const canReadOrder = await resolveOrderReadPermission(
    req.scope,
    req.auth_context.actor_id,
    req.auth_context.actor_type,
  )
  if (!canReadOrder) {
    return res.status(403).json({
      type: "forbidden",
      message: ORDER_READ_PERMISSION_MESSAGE,
    })
  }

  return res.status(200).json(await adminOrderWalletRefund(req.scope, req.params.id))
}

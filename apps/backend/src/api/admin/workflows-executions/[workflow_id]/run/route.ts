import { POST as nativePOST } from "@medusajs/medusa/api/admin/workflows-executions/[workflow_id]/run/route"
import { MedusaError } from "@medusajs/framework/utils"
import {
  createFulfillmentWorkflowId, createOrderFulfillmentWorkflowId,
  createOrderShipmentWorkflowId, createShipmentWorkflowId, updateFulfillmentWorkflowId,
} from "@medusajs/medusa/core-flows"

const dispatchWorkflows = new Set([
  createFulfillmentWorkflowId, createOrderFulfillmentWorkflowId,
  createOrderShipmentWorkflowId, createShipmentWorkflowId, updateFulfillmentWorkflowId,
])

export const POST: typeof nativePOST = async (req, res) => {
  if (dispatchWorkflows.has(req.params.workflow_id)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Use the guarded order or fulfillment API for dispatch.")
  }
  return nativePOST(req, res)
}

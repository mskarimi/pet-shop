import {
  createOrderFulfillmentWorkflow, createOrderShipmentWorkflow,
  type CreateOrderFulfillmentWorkflowInput, type CreateOrderShipmentWorkflowInput,
} from "@medusajs/medusa/core-flows"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { withOrderOperation } from "./shipment-permission"

// The native workflows expose only post-effect hooks. Automation enters these
// workflows so the same order lock spans the eligibility check and native run.
const dispatchFulfillment = createStep("dispatch-eligible-order-fulfillment-step", async (
  input: CreateOrderFulfillmentWorkflowInput, { container },
) => new StepResponse(await withOrderOperation(container, input.order_id, "fulfill", async () => {
  const { result } = await createOrderFulfillmentWorkflow(container).run({ input })
  return result
}, input.items)))

const dispatchShipment = createStep("dispatch-eligible-order-shipment-step", async (
  input: CreateOrderShipmentWorkflowInput, { container },
) => new StepResponse(await withOrderOperation(container, input.order_id, "ship", async () => {
  await createOrderShipmentWorkflow(container).run({ input })
})))

export const dispatchOrderFulfillmentWorkflow = createWorkflow("dispatch-eligible-order-fulfillment", (input: CreateOrderFulfillmentWorkflowInput) =>
  new WorkflowResponse(dispatchFulfillment(input)),
)

export const dispatchOrderShipmentWorkflow = createWorkflow("dispatch-eligible-order-shipment", (input: CreateOrderShipmentWorkflowInput) =>
  new WorkflowResponse(dispatchShipment(input)),
)

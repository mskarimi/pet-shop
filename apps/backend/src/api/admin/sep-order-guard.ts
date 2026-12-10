import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"

import { withOrderOperation, type OrderOperation } from "../../workflows/order/shipment-permission"

type AdminRequest = { scope: MedusaContainer; params: Record<string, string> }

export function guardNativeOrderOperation<Request extends AdminRequest, Response>(
  handle: (req: Request, res: Response) => Promise<void>,
  operation: OrderOperation,
  getOrderId: (req: Request) => Promise<string | null> | string = (req) => req.params.id,
) {
  return async (req: Request, res: Response) => {
    const orderId = await getOrderId(req)
    if (!orderId) return await handle(req, res)
    await withOrderOperation(req.scope, orderId, operation, () => handle(req, res))
  }
}

export async function orderForFulfillment(req: AdminRequest) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_fulfillment",
    filters: { fulfillment_id: req.params.id },
    fields: ["order_id"],
  })
  return data[0]?.order_id ?? null
}

export function guardNativePaymentOperation<Request extends AdminRequest, Response>(
  handle: (req: Request, res: Response) => Promise<void>,
) {
  return async (req: Request, res: Response) => {
    const payments = req.scope.resolve(Modules.PAYMENT)
    const payment = await payments.retrievePayment(req.params.id)
    if (payment.provider_id === SEP_PROVIDER_ID) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "عملیات مستقیم روی پرداخت سپ مجاز نیست.")
    }
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: links } = await query.graph({
      entity: "order_payment_collection",
      filters: { payment_collection_id: payment.payment_collection_id },
      fields: ["order_id"],
    })
    const orderId = links[0]?.order_id
    if (!orderId) return await handle(req, res)
    await req.scope.resolve(Modules.LOCKING).execute(`order-settlement:${orderId}`, async () => {
      const cancellations = req.scope.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
      const [audit] = await cancellations.listOrderCancellations({
        order_id: orderId, status: ["pending", "failed", "completed"],
      }, { take: 1 })
      if (audit) throw new MedusaError(MedusaError.Types.CONFLICT, "سفارش در انتظار تعیین نتیجه تسویه است.")
      await handle(req, res)
    }, { timeout: 30 })
  }
}

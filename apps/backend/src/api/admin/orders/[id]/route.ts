import { GET as nativeGET, POST } from "@medusajs/medusa/api/admin/orders/[id]/route"
import { withOrderPaymentProjection } from "../../../../workflows/order/sep-order-payment-outcome"

export const GET = withOrderPaymentProjection(nativeGET as never, "single")
export { POST }

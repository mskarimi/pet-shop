import { GET as nativeGET } from "@medusajs/medusa/api/admin/orders/route"
import { withOrderPaymentProjection } from "../../../workflows/order/sep-order-payment-outcome"

export const GET = withOrderPaymentProjection(nativeGET as never, "list")

import { MedusaService } from "@medusajs/framework/utils"

import OrderCancellation from "./models/order-cancellation"

class OrderCancellationService extends MedusaService({ OrderCancellation }) {}

export default OrderCancellationService

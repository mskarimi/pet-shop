import { Module } from "@medusajs/framework/utils"

import OrderCancellationService from "./service"

export const ORDER_CANCELLATION_MODULE = "orderCancellation"

export default Module(ORDER_CANCELLATION_MODULE, {
  service: OrderCancellationService,
})

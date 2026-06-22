import { Module } from "@medusajs/framework/utils"

import PaymentResultService from "./service"

export const PAYMENT_RESULT_MODULE = "paymentResult"

export default Module(PAYMENT_RESULT_MODULE, {
  service: PaymentResultService,
})

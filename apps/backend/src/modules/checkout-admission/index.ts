import { Module } from "@medusajs/framework/utils"
import CheckoutAdmissionService from "./service"

export const CHECKOUT_ADMISSION_MODULE = "checkoutAdmission"
export default Module(CHECKOUT_ADMISSION_MODULE, { service: CheckoutAdmissionService })

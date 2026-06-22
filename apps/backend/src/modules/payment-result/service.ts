import { MedusaService } from "@medusajs/framework/utils"

import PaymentResult from "./models/payment-result"

class PaymentResultService extends MedusaService({ PaymentResult }) {}

export default PaymentResultService

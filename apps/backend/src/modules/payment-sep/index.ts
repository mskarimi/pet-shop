import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import SepPaymentProvider from "./provider"

export default ModuleProvider(Modules.PAYMENT, { services: [SepPaymentProvider] })

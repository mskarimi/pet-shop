import { ModuleProvider, Modules } from "@medusajs/framework/utils"

import JibimoPaymentProvider from "./provider"

export default ModuleProvider(Modules.PAYMENT, {
  services: [JibimoPaymentProvider],
})

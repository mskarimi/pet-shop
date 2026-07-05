import { MedusaService } from "@medusajs/framework/utils"

import WalletTopUp from "./models/wallet-top-up"

class WalletTopUpService extends MedusaService({ WalletTopUp }) {}

export default WalletTopUpService

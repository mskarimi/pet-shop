import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getAuthenticatedCustomerId } from "../../../wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../../modules/wallet-top-up/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await topUpService.retrieveWalletTopUp(req.params.id)
  if ((topUp as any).customer_id !== customerId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "این شارژ کیف پول متعلق به مشتری وارد شده نیست.")
  res.status(200).json({ top_up: topUp })
}

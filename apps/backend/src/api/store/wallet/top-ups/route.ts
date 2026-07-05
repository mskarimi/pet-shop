import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAuthenticatedCustomerId } from "../../wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../../../modules/wallet-top-up"
import WalletTopUpService from "../../../../modules/wallet-top-up/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const topUpService = req.scope.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUps = await topUpService.listWalletTopUps({ customer_id: customerId }, { take: 50, order: { created_at: "DESC" } } as any)
  res.status(200).json({ top_ups: topUps })
}

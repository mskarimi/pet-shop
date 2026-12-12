import type { Context, InferTypeOf } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import { recordSepGatewayEvidence } from "../payment-sep/gateway-evidence"

import WalletTopUp from "./models/wallet-top-up"
import WalletTopUpDiscrepancyReview from "./models/wallet-top-up-discrepancy-review"
import WalletTopUpGatewayCall from "./models/wallet-top-up-gateway-call"

type WalletTopUpPatch = Omit<Partial<InferTypeOf<typeof WalletTopUp>>, "id">

class WalletTopUpService extends MedusaService({
  WalletTopUp,
  WalletTopUpGatewayCall,
  WalletTopUpDiscrepancyReview,
}) {
  @InjectTransactionManager()
  async startGatewayCall(
    input: { top_up_id: string; operation: "request" | "verify" | "inquire"; requested_at: Date },
    patch: WalletTopUpPatch | ((callId: string) => WalletTopUpPatch) = {},
    @MedusaContext() context: Context = {},
  ) {
    const call = await this.createWalletTopUpGatewayCalls(input, context)
    const callRecord = Array.isArray(call) ? call[0] : call
    const updates = typeof patch === "function" ? patch(callRecord.id) : patch
    if (Object.keys(updates).length > 0) {
      await this.updateWalletTopUps({ ...updates, id: input.top_up_id }, context)
    }
    return callRecord
  }

  @InjectTransactionManager()
  async finishGatewayCall(
    id: string,
    observation: Record<string, unknown>,
    completedAt: Date,
    patch: WalletTopUpPatch = {},
    project = true,
    @MedusaContext() context: Context = {},
  ) {
    const call = await this.retrieveWalletTopUpGatewayCall(id, {}, context)
    if (call.completed_at) return call
    const saved = {
      ...observation,
      call_id: id,
      operation: call.operation,
      requested_at: call.requested_at.toISOString(),
      observed_at: completedAt.toISOString(),
    }
    const updatedCall = await this.updateWalletTopUpGatewayCalls(
      { id, observation: saved, completed_at: completedAt },
      context,
    )
    if (project) {
      const topUp = await this.retrieveWalletTopUp(call.top_up_id, {}, context)
      await this.updateWalletTopUps(
        {
          ...patch,
          id: topUp.id,
          gateway_evidence: recordSepGatewayEvidence(topUp.gateway_evidence, saved),
        },
        context,
      )
    }
    return Array.isArray(updatedCall) ? updatedCall[0] : updatedCall
  }
}

export default WalletTopUpService

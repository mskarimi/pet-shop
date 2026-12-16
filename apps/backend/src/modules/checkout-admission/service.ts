import { createHash } from "node:crypto"
import { validateSepPayableLink } from "../payment-sep/jibimo-client"
import type { Context, InferTypeOf } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaError, MedusaService } from "@medusajs/framework/utils"
import { recordSepGatewayEvidence } from "../payment-sep/gateway-evidence"
import CheckoutAdmission from "./models/checkout-admission"
import SepGatewayCall from "./models/sep-gateway-call"
import SepGatewayFixture from "./models/sep-gateway-fixture"
import SepTransactionClaim from "./models/sep-transaction-claim"

type AttemptPatch = Omit<Partial<InferTypeOf<typeof CheckoutAdmission>>, "id" | "verified_amount"> & {
  verified_amount?: number | null
}

export type SepTransactionNamespace = "live" | "fixture"
export type SepTransactionPurpose = "checkout" | "wallet_top_up"

export default class CheckoutAdmissionService extends MedusaService({
  CheckoutAdmission,
  SepGatewayFixture,
  SepGatewayCall,
  SepTransactionClaim,
}) {
  async findSepTransactionClaim(namespace: SepTransactionNamespace, gatewayTransactionId: string) {
    const [claim] = await this.listSepTransactionClaims(
      { namespace, gateway_transaction_id: gatewayTransactionId },
      { take: 1 },
    )
    return claim ?? null
  }

  async claimSepTransaction(input: {
    namespace: SepTransactionNamespace
    gateway_transaction_id: string
    purpose: SepTransactionPurpose
    attempt_id: string
    payable_link?: string
  }) {
    const { payable_link, ...claim } = input
    const payableLinkKey = payable_link === undefined ? undefined : createHash("sha256")
      .update(input.namespace === "live" ? validateSepPayableLink(payable_link).href : payable_link)
      .digest("hex")
    const matches = (existing: Awaited<ReturnType<CheckoutAdmissionService["findSepTransactionClaim"]>>) =>
      existing && existing.purpose === input.purpose && existing.attempt_id === input.attempt_id &&
      (payableLinkKey === undefined || existing.payable_link_key === payableLinkKey)
    const existing = await this.findSepTransactionClaim(input.namespace, input.gateway_transaction_id)
    if (existing) {
      if (payableLinkKey && existing.payable_link_key === null &&
        existing.purpose === input.purpose && existing.attempt_id === input.attempt_id) {
        try {
          await this.updateSepTransactionClaims({
            selector: { id: existing.id, payable_link_key: null },
            data: { payable_link_key: payableLinkKey },
          })
        } catch {
          throw new MedusaError(MedusaError.Types.CONFLICT, "SEP payable link ownership conflict")
        }
        const updated = await this.findSepTransactionClaim(input.namespace, input.gateway_transaction_id)
        if (matches(updated)) return updated
      }
      if (matches(existing)) {
        return existing
      }
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "شناسه تراکنش درگاه قبلاً به درخواست دیگری اختصاص یافته است.",
      )
    }

    try {
      const created = await this.createSepTransactionClaims({ ...claim, ...(payableLinkKey === undefined ? {} : { payable_link_key: payableLinkKey }) })
      return Array.isArray(created) ? created[0] : created
    } catch {
      const raced = await this.findSepTransactionClaim(input.namespace, input.gateway_transaction_id)
      if (matches(raced)) {
        return raced
      }
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "شناسه تراکنش درگاه قبلاً به درخواست دیگری اختصاص یافته است.",
      )
    }
  }

  async activeForCart(cartId: string) {
    const [admission] = await this.listCheckoutAdmissions({ cart_id: cartId, active: true }, { take: 1 })
    return admission
  }

  @InjectTransactionManager()
  async startSepGatewayCall(
    input: { attempt_id: string; operation: "verify" | "inquire"; requested_at: Date },
    patch: AttemptPatch | ((id: string) => AttemptPatch) = {},
    @MedusaContext() context: Context = {},
  ) {
    const call = await this.createSepGatewayCalls(input, context)
    await this.updateCheckoutAdmissions({ ...(typeof patch === "function" ? patch(call.id) : patch), id: input.attempt_id }, context)
    return call
  }

  @InjectTransactionManager()
  async finishSepGatewayCall(
    id: string,
    observation: Record<string, unknown>,
    completedAt: Date,
    patch: AttemptPatch & { confirms_payment?: boolean } = {},
    project = true,
    @MedusaContext() context: Context = {},
  ) {
    const call = await this.retrieveSepGatewayCall(id, {}, context)
    if (call.completed_at) return call
    const saved = {
      ...observation, call_id: id, operation: call.operation,
      requested_at: call.requested_at.toISOString(), observed_at: completedAt.toISOString(),
    }
    const completed = await this.updateSepGatewayCalls({ id, observation: saved, completed_at: completedAt }, context)
    if (project) {
      const attempt = await this.retrieveCheckoutAdmission(call.attempt_id, {}, context)
      const { confirms_payment, ...updates } = patch
      await this.updateCheckoutAdmissions({
        ...updates, id: attempt.id,
        gateway_evidence: recordSepGatewayEvidence(attempt.gateway_evidence, saved),
        ...(confirms_payment ? { confirmation_call_id: id } : {}),
      }, context)
    }
    return completed
  }
}

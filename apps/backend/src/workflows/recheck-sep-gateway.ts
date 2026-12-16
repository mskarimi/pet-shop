import { MathBN } from "@medusajs/framework/utils"
import type CheckoutAdmissionService from "../modules/checkout-admission/service"
import { fixtureGateway, fixtureSepEnabled } from "../modules/payment-sep/fixture-gateway"
import { jibimoClient, liveSepConfig, liveSepEnabled, liveSepWalletTopUpConfig, SepGatewayError } from "../modules/payment-sep/jibimo-client"
import { resolutionConflict } from "../modules/payment-sep/operator-resolution"
import { SepTerminalDeferredError, type SepTerminalLimiter } from "../modules/payment-sep/terminal-limiter"

export async function recheckSepGateway(
  admissions: CheckoutAdmissionService,
  attempt: { id: string; trx: string; amount: number; terminal: string | null },
  purpose: "checkout" | "wallet_top_up",
  now: Date,
  limiter?: SepTerminalLimiter,
): Promise<Record<string, unknown>> {
  try {
    if (attempt.terminal) {
      if (!liveSepEnabled()) resolutionConflict()
      const config = purpose === "checkout" ? liveSepConfig() : liveSepWalletTopUpConfig()
      if (config.terminal !== attempt.terminal) resolutionConflict()
      const evidence = await jibimoClient(config, fetch, limiter).inquire(attempt.trx, {
        priority: "recheck",
        purpose: "admin_recheck",
        deadlineAt: now,
      })
      if (evidence.trx !== attempt.trx || evidence.amount !== attempt.amount ||
        (evidence.terminal !== null && evidence.terminal !== attempt.terminal)) {
        return { outcome: "mismatch", http_status: 200 }
      }
      return { ...evidence, outcome: "response", http_status: 200 }
    }
    if (!fixtureSepEnabled()) resolutionConflict()
    const tx = await fixtureGateway(admissions).inquire(attempt.trx)
    if (!tx || tx.attempt_id !== attempt.id || tx.id !== attempt.trx || !MathBN.eq(tx.amount, attempt.amount)) {
      return { outcome: "mismatch" }
    }
    return {
      trx: tx.id, amount: MathBN.convert(tx.amount).toNumber(), terminal: null,
      state: tx.verified_at ? 100 : tx.paid_at ? 99 : 0,
      status: tx.verified_at ? 1 : 0,
      original_request_closed: Boolean(tx.closed_at && tx.closed_at <= now),
      no_outstanding_payment: !tx.paid_at && !tx.verified_at,
      bank_tracking_code: tx.bank_tracking_code,
      outcome: "response", http_status: 200,
    }
  } catch (error) {
    if (error instanceof SepTerminalDeferredError) {
      return {
        outcome: "deferred",
        http_status: null,
        retry_after_ms: error.retryAfterMs,
        request_not_sent: true,
        defer_reason: error.deferReason,
      }
    }
    if (!(error instanceof SepGatewayError)) throw error
    return { outcome: error.category, http_status: error.status ?? null, retry_after_ms: error.retryAfterMs }
  }
}

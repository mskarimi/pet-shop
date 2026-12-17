import { MedusaError } from "@medusajs/framework/utils"

import { sepIssuanceTiming } from "./reconciliation-timing"
import type CheckoutAdmissionService from "../checkout-admission/service"
import {
  formatSepAmountOutOfRangeMessage,
  isValidSepAmount,
  SEP_AMOUNT_OUT_OF_RANGE_CODE,
} from "./amount-policy"

export const fixtureSepEnabled = () => process.env.NODE_ENV === "test" && process.env.SEP_TEST_PROVIDER === "true"

export const newFixtureSepPaymentsEnabled = () => fixtureSepEnabled() && process.env.SEP_ADMISSION_PAUSED !== "true"

export const SEP_FIXTURE_TRX = /^sepfx_[0-9A-Z]+$/i
export const SEP_FIXTURE_FOLLOW_UP_MS = 24 * 60 * 60 * 1_000

const cancelledFixtureTransactions = new Set<string>()

export function isFixtureSepCancelled(transactionId: string) {
  return fixtureSepEnabled() && cancelledFixtureTransactions.has(transactionId)
}

export function requireFixtureSep() {
  if (!fixtureSepEnabled()) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP is unavailable")
}

export function fixtureGateway(service: CheckoutAdmissionService) {
  return {
    async findByAttempt(attemptId: string) {
      const [transaction] = await service.listSepGatewayFixtures({ attempt_id: attemptId }, { take: 1 })
      return transaction
    },
    async request(attemptId: string, amount: number) {
      requireFixtureSep()
      if (!isValidSepAmount(amount)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          formatSepAmountOutOfRangeMessage(),
          SEP_AMOUNT_OUT_OF_RANGE_CODE,
        )
      }
      return service.createSepGatewayFixtures({ attempt_id: attemptId, amount })
    },
    async inquire(transactionId: string) {
      requireFixtureSep()
      const [transaction] = await service.listSepGatewayFixtures({ id: transactionId }, { take: 1 })
      return transaction
    },
    async verify(transactionId: string, now: Date) {
      const transaction = await this.inquire(transactionId)
      if (!transaction?.paid_at || transaction.verified_at) return transaction
      if (now.getTime() >= transaction.paid_at.getTime() + 30 * 60_000) return transaction
      return service.updateSepGatewayFixtures({ id: transactionId, verified_at: now })
    },

    async pay(transactionId: string) {
      const transaction = await this.inquire(transactionId)
      if (!transaction) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP transaction was not found")
      if (transaction.paid_at) return
      const now = new Date()
      if (
        cancelledFixtureTransactions.has(transaction.id) ||
        transaction.closed_at ||
        now >= sepIssuanceTiming(transaction.created_at).link_expires_at
      ) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "SEP transaction is closed")
      }
      await service.updateSepGatewayFixtures({ id: transaction.id, paid_at: now })
    },

    async cancel(transactionId: string) {
      const transaction = await this.inquire(transactionId)
      if (!transaction) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP transaction was not found")
      if (transaction.paid_at || transaction.verified_at) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "SEP transaction is already paid")
      }
      const now = new Date()
      cancelledFixtureTransactions.add(transaction.id)
      if (!transaction.closed_at) {
        await service.updateSepGatewayFixtures({ id: transaction.id, closed_at: now })
      }
    },
  }
}

function buildFixtureUrl(path: string) {
  const base = process.env.BACKEND_PUBLIC_URL ?? "http://127.0.0.1:9000"
  const url = new URL(path, `${base.replace(/\/$/, "")}/`)
  if (!["http:", "https:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.username || url.password) {
    throw new Error("Invalid SEP fixture backend URL")
  }
  return url.toString()
}

export function fixturePaymentLink(trx: string) {
  return buildFixtureUrl(`payment/gateways/sep/fixture/${trx}`)
}

export function walletFixturePaymentLink(trx: string) {
  return buildFixtureUrl(`payment/wallet/sep/fixture/${trx}`)
}

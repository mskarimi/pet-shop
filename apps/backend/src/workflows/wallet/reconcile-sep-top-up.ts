import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { CHECKOUT_ADMISSION_MODULE } from "../../modules/checkout-admission"
import type CheckoutAdmissionService from "../../modules/checkout-admission/service"
import { creditSettlementOnce, recoverSettlementCredit } from "../../modules/order-cancellation/settlement-credit"
import {
  fixtureGateway,
  requireFixtureSep,
  walletFixturePaymentLink,
} from "../../modules/payment-sep/fixture-gateway"
import {
  jibimoClient,
  liveSepEnabled,
  liveSepWalletTopUpConfig,
  SepGatewayError,
  type GatewayEvidence,
} from "../../modules/payment-sep/jibimo-client"
import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import type WalletTopUpService from "../../modules/wallet-top-up/service"
import { withCustomerWallet, withWalletTopUpAttempt } from "../../modules/wallet-top-up/wallet-lock"
import { ensureWalletTopUpDiscrepancyReview } from "./discrepancy-review"

export const WALLET_SEP_RETRY_LIMIT = 20
const WALLET_LOCAL_RETRY_LIMIT = 5
const WALLET_RETRY_MS = 60_000

type TopUpRow = Awaited<ReturnType<WalletTopUpService["retrieveWalletTopUp"]>>

export type WalletSepObservation = GatewayEvidence & {
  paid_at?: Date | null
  original_request_closed?: boolean
  no_outstanding_payment?: boolean
}

export type WalletSepReconciliationAdapter = {
  inquire: (topUp: TopUpRow) => Promise<WalletSepObservation | null>
  verify: (trx: string, requestedAt: Date) => Promise<WalletSepObservation | null>
  link?: (trx: string) => string
}

const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

export function matchesWalletTopUpObservation(
  topUp: Pick<TopUpRow, "amount" | "gateway_expected_terminal">,
  expectedTrx: string,
  observation: Pick<GatewayEvidence, "trx" | "amount" | "terminal">,
): boolean {
  return (
    observation.trx === expectedTrx &&
    MathBN.eq(observation.amount, topUp.amount) &&
    (observation.terminal === null || observation.terminal === topUp.gateway_expected_terminal)
  )
}

export async function signalWalletSepTopUp(
  container: MedusaContainer,
  trx: string,
  fixture: boolean,
  now = new Date(),
) {
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const namespace = fixture ? "fixture" : "live"
  const claim = await admissions.findSepTransactionClaim(namespace, trx)
  if (!claim || claim.purpose !== "wallet_top_up") return null

  const [match] = await topUps.listWalletTopUps(
    { id: claim.attempt_id, gateway: "sep", gateway_transaction_id: trx },
    { take: 1 },
  )
  if (!match || fixture !== !match.gateway_expected_terminal) return null

  return withWalletTopUpAttempt(container, match.id, async () => {
    const topUp = await topUps.retrieveWalletTopUp(match.id)
    if (
      topUp.gateway === "sep" &&
      topUp.issuance_state === "issued" &&
      topUp.status === "pending"
    ) {
      const exhaustedUnpaid =
        topUp.gateway_retry_count === WALLET_SEP_RETRY_LIMIT &&
        topUp.unpaid_poll_observed &&
        topUp.next_check_at === null
      if (!topUp.callback_received_at || exhaustedUnpaid) {
        const canEnqueue =
          exhaustedUnpaid ||
          topUp.gateway_retry_count === 0 ||
          topUp.gateway_evidence?.state === 0
        await topUps.updateWalletTopUps({
          id: topUp.id,
          callback_received_at: topUp.callback_received_at ?? now,
          ...(canEnqueue ? { next_check_at: now } : {}),
        })
      }
    }
    return topUp.id
  })
}

export async function reconcileWalletSepTopUp(
  container: MedusaContainer,
  id: string,
  now: Date,
  adapter: WalletSepReconciliationAdapter,
) {
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const next = new Date(now.getTime() + WALLET_RETRY_MS)

  const shouldSettle = await withWalletTopUpAttempt(container, id, async () => {
    const topUp = await topUps.retrieveWalletTopUp(id)
    if (topUp.gateway !== "sep" || !topUp.next_check_at || topUp.next_check_at > now) {
      return false
    }

    const namespace = topUp.gateway_expected_terminal ? "live" : "fixture"

    if (topUp.issuance_state === "credited") {
      if (topUp.link_closed_at || !topUp.gateway_transaction_id) {
        await topUps.updateWalletTopUps({ id, active_unresolved: false, next_check_at: null })
        return false
      }
      for (const abandoned of await topUps.listWalletTopUpGatewayCalls({ top_up_id: id, completed_at: null })) {
        await topUps.finishGatewayCall(abandoned.id, { outcome: "abandoned" }, now, {}, false)
      }
      const processingStarted = Date.now()
      const clock = () => new Date(now.getTime() + Math.max(0, Date.now() - processingStarted))
      const call = await topUps.startGatewayCall(
        { top_up_id: id, operation: "inquire", requested_at: now },
        { next_check_at: next },
      )
      try {
        const observation = await adapter.inquire(topUp)
        const observedAt = clock()
        if (!observation) {
          await topUps.finishGatewayCall(call.id, { outcome: "missing" }, observedAt)
          return false
        }
        const matches = matchesWalletTopUpObservation(topUp, topUp.gateway_transaction_id, observation)
        const closed = matches && observation.original_request_closed === true
        await topUps.finishGatewayCall(
          call.id,
          {
            trx: observation.trx,
            amount: observation.amount,
            status: observation.status,
            state: observation.state,
            terminal: observation.terminal,
            http_status: 200,
            outcome: "response",
            correlation_matched: matches,
            original_request_closed: closed,
          },
          observedAt,
          closed ? { link_closed_at: observedAt, active_unresolved: false, next_check_at: null } : {},
        )
      } catch (error) {
        await topUps.finishGatewayCall(
          call.id,
          {
            outcome: error instanceof SepGatewayError ? error.category : "unknown",
            http_status: error instanceof SepGatewayError ? error.status ?? null : null,
          },
          clock(),
        )
      }
      return false
    }

    if (topUp.issuance_state === "verified") {
      return !topUp.local_recovery_held
    }

    if (topUp.issuance_state === "claiming") {
      if (topUp.issuance_claim_expires_at && topUp.issuance_claim_expires_at > now) {
        return false
      }
      if (!topUp.gateway_transaction_id && !topUp.gateway_link) {
        let recovered: WalletSepObservation | null = null
        try {
          recovered = await adapter.inquire(topUp)
        } catch {
          recovered = null
        }

        if (recovered && MathBN.eq(recovered.amount, topUp.amount)) {
          try {
            await admissions.claimSepTransaction({
              namespace,
              gateway_transaction_id: recovered.trx,
              purpose: "wallet_top_up",
              attempt_id: id,
            })
            await topUps.updateWalletTopUps({
              id,
              gateway_transaction_id: recovered.trx,
              gateway_link: adapter.link ? adapter.link(recovered.trx) : null,
              issuance_state: "issued",
              issuance_claim_token: null,
              issuance_claim_expires_at: null,
              next_check_at: now,
            })
          } catch {
            await topUps.updateWalletTopUps({
              id,
              issuance_state: "review",
              status: "processing",
              issuance_claim_token: null,
              issuance_claim_expires_at: null,
              failure_reason: "transaction_claim_conflict",
              next_check_at: null,
            })
            await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
              discrepancy_key: `claim_conflict:${recovered.trx}`,
              source: "reconciliation",
              summary: "Recovered gateway transaction conflicts with an existing ownership claim.",
              evidence: { trx: recovered.trx },
            })
            return false
          }
        } else {
          await topUps.updateWalletTopUps({
            id,
            status: "failed",
            issuance_state: "abandoned_unknown",
            issuance_claim_token: null,
            issuance_claim_expires_at: null,
            active_unresolved: false,
            failure_reason: "issuance_interrupted_unknown",
            next_check_at: null,
          })
          return false
        }
      } else {
        await topUps.updateWalletTopUps({
          id,
          issuance_state: "issued",
          issuance_claim_token: null,
          issuance_claim_expires_at: null,
          next_check_at: now,
        })
      }
    }

    const current = await topUps.retrieveWalletTopUp(id)
    if (current.issuance_state !== "issued" || !current.gateway_transaction_id) {
      return false
    }

    const claim = await admissions.findSepTransactionClaim(namespace, current.gateway_transaction_id)
    if (!claim || claim.purpose !== "wallet_top_up" || claim.attempt_id !== current.id) {
      await topUps.updateWalletTopUps({
        id,
        issuance_state: "review",
        status: "processing",
        failure_reason: "transaction_claim_mismatch",
        next_check_at: null,
      })
      await ensureWalletTopUpDiscrepancyReview(topUps, current, {
        discrepancy_key: `claim_mismatch:${current.gateway_transaction_id}`,
        source: "reconciliation",
        summary: "Wallet top-up transaction ownership claim is missing or belongs to another attempt.",
        evidence: { trx: current.gateway_transaction_id, claim_purpose: claim?.purpose ?? null },
      })
      return false
    }

    const retry = current.gateway_retry_count + 1
    const callbackAfterExhaustion =
      retry === WALLET_SEP_RETRY_LIMIT + 1 &&
      Boolean(current.callback_received_at) &&
      current.unpaid_poll_observed

    for (const abandoned of await topUps.listWalletTopUpGatewayCalls({ top_up_id: id, completed_at: null })) {
      await topUps.finishGatewayCall(abandoned.id, { outcome: "abandoned" }, now, {}, false)
    }

    if (retry > WALLET_SEP_RETRY_LIMIT && !callbackAfterExhaustion) {
      await topUps.updateWalletTopUps({
        id,
        next_check_at: null,
        ...(current.unpaid_poll_observed
          ? {}
          : {
              issuance_state: "review",
              status: "processing",
              failure_reason: "gateway_reconciliation_exhausted",
            }),
      })
      if (!current.unpaid_poll_observed) {
        await ensureWalletTopUpDiscrepancyReview(topUps, current, {
          discrepancy_key: `reconcile_exhausted:${current.gateway_transaction_id}`,
          source: "reconciliation",
          summary: "SEP wallet top-up reconciliation exhausted without an unpaid poll or terminal confirmation.",
          evidence: { trx: current.gateway_transaction_id, retry_count: current.gateway_retry_count },
        })
      }
      return false
    }

    const processingStarted = Date.now()
    const clock = () => new Date(now.getTime() + Math.max(0, Date.now() - processingStarted))

    async function observe(operation: "inquire" | "verify", trx: string) {
      const requestedAt = operation === "inquire" ? now : clock()
      const call = await topUps.startGatewayCall(
        { top_up_id: id, operation, requested_at: requestedAt },
        {
          next_check_at: next,
          gateway_retry_count: operation === "inquire" ? retry : retry + 1,
        },
      )

      let observation: WalletSepObservation | null
      try {
        observation =
          operation === "verify"
            ? await adapter.verify(trx, requestedAt)
            : await adapter.inquire(current)
      } catch (error) {
        await topUps.finishGatewayCall(
          call.id,
          {
            outcome: error instanceof SepGatewayError ? error.category : "unknown",
            http_status: error instanceof SepGatewayError ? error.status ?? null : null,
          },
          clock(),
        )
        return { verifyTrx: null as string | null, settledReady: false }
      }

      const observedAt = clock()
      if (!observation) {
        await topUps.finishGatewayCall(call.id, { outcome: "missing" }, observedAt)
        return { verifyTrx: null, settledReady: false }
      }

      const { paid_at, ...evidence } = observation
      const matches = matchesWalletTopUpObservation(current, trx, evidence)

      const confirmed = matches && evidence.status === 1 && [100, 101].includes(evidence.state)
      const release =
        matches &&
        evidence.original_request_closed === true &&
        evidence.no_outstanding_payment === true
      const dispute = !matches || [102, -7, -4, -3].includes(evidence.state)
      const unpaid = matches && evidence.state === 0 && !release
      const verifyTrx =
        matches &&
        evidence.state === 99 &&
        operation === "inquire" &&
        paid_at &&
        paid_at <= observedAt &&
        observedAt.getTime() - paid_at.getTime() < 30 * 60_000
          ? evidence.trx
          : null
      const hold = dispute || (evidence.state === 99 && !verifyTrx)

      const closedAt = matches && (release || evidence.original_request_closed === true) ? observedAt : null

      await topUps.finishGatewayCall(
        call.id,
        {
          ...evidence,
          http_status: 200,
          outcome: "response",
          paid_at: paid_at?.toISOString() ?? null,
        },
        observedAt,
        release
          ? {
              issuance_state: "terminal_unpaid",
              status: "failed",
              failure_reason: "payment_unpaid_closed",
              link_closed_at: closedAt,
              active_unresolved: false,
              next_check_at: null,
            }
          : confirmed
            ? {
                issuance_state: "verified",
                status: "processing",
                verified_at: observedAt,
                verified_amount: evidence.amount,
                gateway_terminal_code: evidence.terminal,
                bank_tracking_code: evidence.bank_tracking_code ?? null,
                link_closed_at: closedAt,
                failure_reason: null,
                next_check_at: observedAt,
              }
            : hold
              ? {
                  issuance_state: "review",
                  status: "processing",
                  failure_reason: "gateway_discrepancy_requires_review",
                  next_check_at: null,
                }
              : unpaid
                ? {
                    unpaid_poll_observed: true,
                    ...(retry >= WALLET_SEP_RETRY_LIMIT ? { next_check_at: null } : {}),
                  }
                : {},
      )

      if (hold) {
        await ensureWalletTopUpDiscrepancyReview(topUps, current, {
          discrepancy_key: `gateway_${operation}_${evidence.state}_${evidence.trx}`,
          source: "gateway_reconciliation",
          summary: dispute
            ? "Gateway evidence mismatch or disputed state requires manual review."
            : "Gateway state 99 missing trusted payment timestamp within 30-minute window.",
          evidence: {
            operation,
            trx: evidence.trx,
            amount: evidence.amount,
            expected_amount: MathBN.convert(current.amount).toNumber(),
            state: evidence.state,
            status: evidence.status,
            terminal: evidence.terminal,
          },
        })
      }

      return { verifyTrx, settledReady: confirmed }
    }

    const inquiry = await observe("inquire", current.gateway_transaction_id)
    if (inquiry.verifyTrx) {
      return (await observe("verify", inquiry.verifyTrx)).settledReady
    }
    return inquiry.settledReady
  })

  if (!shouldSettle) return

  try {
    await withWalletTopUpAttempt(container, id, async () => {
      const topUp = await topUps.retrieveWalletTopUp(id)
      if (
        topUp.gateway !== "sep" ||
        topUp.issuance_state !== "verified" ||
        !topUp.verified_at ||
        topUp.local_recovery_held ||
        topUp.currency_code !== "irr" ||
        !topUp.gateway_transaction_id
      ) {
        return
      }

      const amount = MathBN.convert(topUp.amount).toNumber()
      const verifiedAmount = MathBN.convert(topUp.verified_amount ?? 0).toNumber()
      if (!Number.isSafeInteger(amount) || amount <= 0 || verifiedAmount !== amount) {
        await topUps.updateWalletTopUps({
          id,
          issuance_state: "review",
          status: "processing",
          local_recovery_held: true,
          failure_reason: "verified_amount_mismatch",
          next_check_at: null,
        })
        await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
          discrepancy_key: `amount_mismatch:${topUp.gateway_transaction_id}`,
          source: "settlement",
          summary: "Verified amount does not match requested top-up amount.",
          evidence: { amount, verified_amount: verifiedAmount },
        })
        return
      }

      const namespace = topUp.gateway_expected_terminal ? "live" : "fixture"
      const claim = await admissions.findSepTransactionClaim(namespace, topUp.gateway_transaction_id)
      if (!claim || claim.purpose !== "wallet_top_up" || claim.attempt_id !== topUp.id) {
        await topUps.updateWalletTopUps({
          id,
          issuance_state: "review",
          status: "processing",
          local_recovery_held: true,
          failure_reason: "transaction_claim_mismatch",
          next_check_at: null,
        })
        await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
          discrepancy_key: `settlement_claim_mismatch:${topUp.gateway_transaction_id}`,
          source: "settlement",
          summary: "Ownership claim check failed before wallet credit settlement.",
          evidence: { trx: topUp.gateway_transaction_id },
        })
        return
      }

      await withCustomerWallet(container, topUp.customer_id, topUp.currency_code, async () => {
        const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
        const [existingAccount] = await storeCredit.listStoreCreditAccounts(
          { customer_id: topUp.customer_id, currency_code: topUp.currency_code },
          { take: 1 },
        )

        if (topUp.store_credit_account_id && topUp.store_credit_account_id !== existingAccount?.id) {
          await topUps.updateWalletTopUps({
            id,
            issuance_state: "review",
            status: "processing",
            local_recovery_held: true,
            failure_reason: "wallet_credit_requires_review",
            next_check_at: null,
          })
          await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
            discrepancy_key: `account_mismatch:${topUp.id}`,
            source: "settlement",
            summary: "Recorded store credit account ID does not match customer wallet account.",
            evidence: {
              recorded_account_id: topUp.store_credit_account_id,
              actual_account_id: existingAccount?.id ?? null,
            },
          })
          return
        }

        const settlementInput = (accountId: string) => ({
          account_id: accountId,
          customer_id: topUp.customer_id,
          currency_code: topUp.currency_code,
          amount,
          reference: "wallet_top_up" as const,
          reference_id: topUp.id,
        })

        const recovered = existingAccount
          ? await recoverSettlementCredit(storeCredit, settlementInput(existingAccount.id))
          : null

        if (recovered && existingAccount) {
          if (topUp.store_credit_transaction_id && topUp.store_credit_transaction_id !== recovered.id) {
            await topUps.updateWalletTopUps({
              id,
              issuance_state: "review",
              status: "processing",
              local_recovery_held: true,
              failure_reason: "wallet_credit_requires_review",
              next_check_at: null,
            })
            await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
              discrepancy_key: `credit_tx_mismatch:${recovered.id}`,
              source: "settlement",
              summary: "Recovered ledger credit transaction ID differs from recorded transaction ID.",
              evidence: {
                recorded_tx_id: topUp.store_credit_transaction_id,
                recovered_tx_id: recovered.id,
              },
            })
            return
          }

          await topUps.updateWalletTopUps({
            id,
            status: "succeeded",
            issuance_state: "credited",
            store_credit_account_id: existingAccount.id,
            store_credit_transaction_id: recovered.id,
            failure_reason: null,
            processed_at: topUp.processed_at ?? now,
            active_unresolved: !topUp.link_closed_at,
            next_check_at: topUp.link_closed_at ? null : next,
          })
          return
        }

        if (topUp.store_credit_transaction_id) {
          await topUps.updateWalletTopUps({
            id,
            issuance_state: "review",
            status: "processing",
            local_recovery_held: true,
            failure_reason: "wallet_credit_requires_review",
            next_check_at: null,
          })
          await ensureWalletTopUpDiscrepancyReview(topUps, topUp, {
            discrepancy_key: `missing_recorded_credit:${topUp.store_credit_transaction_id}`,
            source: "settlement",
            summary: "Recorded credit transaction ID could not be recovered in ledger.",
            evidence: { recorded_tx_id: topUp.store_credit_transaction_id },
          })
          return
        }

        const account =
          existingAccount ??
          (await storeCredit.createStoreCreditAccounts({
            customer_id: topUp.customer_id,
            currency_code: topUp.currency_code,
          }))

        await topUps.updateWalletTopUps({
          id,
          status: "processing",
          store_credit_account_id: account.id,
          verification_metadata: {
            gateway: "sep",
            trx: topUp.gateway_transaction_id,
            amount,
            reference: topUp.payment_reference,
            currency_code: topUp.currency_code,
            verified_at: topUp.verified_at?.toISOString() ?? null,
          },
        })

        const posted = await creditSettlementOnce(storeCredit, settlementInput(account.id))
        await topUps.updateWalletTopUps({
          id,
          status: "succeeded",
          issuance_state: "credited",
          store_credit_account_id: account.id,
          store_credit_transaction_id: posted.id,
          failure_reason: null,
          processed_at: now,
          active_unresolved: !topUp.link_closed_at,
          next_check_at: topUp.link_closed_at ? null : next,
        })
      })
    })
  } catch (error) {
    await withWalletTopUpAttempt(container, id, async () => {
      const topUp = await topUps.retrieveWalletTopUp(id)
      if (topUp.issuance_state !== "verified") return
      const localRetry = topUp.local_retry_count + 1
      const held = localRetry >= WALLET_LOCAL_RETRY_LIMIT
      await topUps.updateWalletTopUps({
        id,
        local_retry_count: localRetry,
        local_recovery_held: held,
        next_check_at: held ? null : next,
      })
    })
    throw error
  }
}

export async function reconcileFixtureWalletSep(
  container: MedusaContainer,
  id: string,
  now: Date,
) {
  requireFixtureSep()
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await topUps.retrieveWalletTopUp(id)
  if (topUp.gateway !== "sep" || topUp.gateway_expected_terminal) return

  const gateway = fixtureGateway(admissions)
  function observe(transaction: Awaited<ReturnType<typeof gateway.inquire>>) {
    if (!transaction || transaction.attempt_id !== id) return null
    return {
      trx: transaction.id,
      amount: MathBN.convert(transaction.amount).toNumber(),
      terminal: null,
      status: transaction.verified_at ? 1 : 0,
      state: transaction.verified_at ? 100 : transaction.paid_at ? 99 : 0,
      paid_at: transaction.paid_at,
      bank_tracking_code: transaction.bank_tracking_code ?? null,
      original_request_closed: Boolean(transaction.closed_at && transaction.closed_at <= now),
      no_outstanding_payment: !transaction.paid_at && !transaction.verified_at,
    }
  }

  await reconcileWalletSepTopUp(container, id, now, {
    link: walletFixturePaymentLink,
    inquire: async (current) =>
      observe(
        current.gateway_transaction_id
          ? await gateway.inquire(current.gateway_transaction_id)
          : await gateway.findByAttempt(id),
      ),
    verify: async (trx, requestedAt) => observe(await gateway.verify(trx, requestedAt)),
  })
}

export function createLiveWalletSepAdapter(
  gateway: Pick<ReturnType<typeof jibimoClient>, "inquire" | "verify">,
): WalletSepReconciliationAdapter {
  return {
    // WTU-SEP-01 / WTU-SEP-08 blocker: no merchant-confirmed Jibimo response currently
    // proves the original payment link can no longer accept funds, so live observations
    // never set original_request_closed: true until confirmed.
    inquire: (current) =>
      current.gateway_transaction_id
        ? gateway.inquire(current.gateway_transaction_id)
        : Promise.resolve(null),
    verify: gateway.verify,
  }
}

export async function reconcileLiveWalletSep(
  container: MedusaContainer,
  id: string,
  now: Date,
) {
  if (!liveSepEnabled()) return
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = await topUps.retrieveWalletTopUp(id)
  if (topUp.gateway !== "sep" || !topUp.gateway_expected_terminal) return

  const gateway = jibimoClient(liveSepWalletTopUpConfig())
  await reconcileWalletSepTopUp(container, id, now, createLiveWalletSepAdapter(gateway))
}

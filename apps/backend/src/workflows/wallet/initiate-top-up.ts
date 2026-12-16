import {
  isDefinitiveSepIssuanceFailure,
  SEP_PAYMENT_ISSUANCE_FAILED_CODE,
  SEP_PAYMENT_ISSUANCE_FAILED_MESSAGE_FA,
} from "../../modules/payment-sep/issuance-policy"
import { claimSepPayableLink } from "../claim-sep-payable-link"
import { sepPaymentAttemptBlocked } from "../../modules/payment-sep/retry-blocked"
import { sepIssuanceTiming } from "../../modules/payment-sep/reconciliation-timing"
import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_ADMISSION_MODULE } from "../../modules/checkout-admission"
import type CheckoutAdmissionService from "../../modules/checkout-admission/service"
import { isMockWalletTopUpEnabled } from "../../modules/payment-jibimo/config"
import { MockJibimoClient } from "../../modules/payment-jibimo/mock-client"
import {
  formatSepAmountOutOfRangeMessage,
  isValidSepAmount,
  SEP_AMOUNT_OUT_OF_RANGE_CODE,
} from "../../modules/payment-sep/amount-policy"
import {
  fixtureGateway,
  fixtureSepEnabled,
  walletFixturePaymentLink,
} from "../../modules/payment-sep/fixture-gateway"
import { recordSepGatewayEvidence } from "../../modules/payment-sep/gateway-evidence"
import {
  jibimoClient,
  liveSepEnabled,
  liveSepWalletTopUpConfig,
  SepGatewayError,
} from "../../modules/payment-sep/jibimo-client"
import { resolveSepTerminalLimiter } from "../../modules/payment-sep/terminal-limiter"
import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import {
  isWalletTopUpSepAdmissionOpen,
  isWalletTopUpSepConfigured,
  walletTopUpSepBounds,
  walletTopUpSepRateLimit,
} from "../../modules/wallet-top-up/config"
import { projectStoreWalletTopUp, type StoreWalletTopUpDto } from "../../modules/wallet-top-up/projection"
import type WalletTopUpService from "../../modules/wallet-top-up/service"
import {
  withCustomerWalletTopUpIssuance,
  withWalletTopUpAttempt,
} from "./wallet-lock"

export class WalletTopUpHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export type InitiateWalletTopUpInput = {
  customer_id: string
  amount: number
  method?: "sep" | "mock"
  idempotency_key?: string
}

export type InitiateWalletTopUpResult = {
  top_up: StoreWalletTopUpDto
  payment: {
    redirect_url: string | null
    trx: string | null
  }
}

const ISSUANCE_CLAIM_LEASE_MS = 30_000
const backendUrl = () => (process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000").replace(/\/$/, "")
const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value
const walletTopUpReference = () => `wtu_${Date.now()}_${randomUUID().slice(0, 8)}`

async function initiateMockTopUp(
  container: MedusaContainer,
  input: { customer_id: string; amount: number },
): Promise<InitiateWalletTopUpResult> {
  if (!isMockWalletTopUpEnabled()) {
    throw new WalletTopUpHttpError(403, "پرداخت آنلاین در حال حاضر در دسترس نیست.")
  }
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ شارژ کیف پول باید عدد صحیح مثبت بر حسب ریال باشد.")
  }

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const topUpService = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const topUp = entity(await topUpService.createWalletTopUps({
    customer_id: input.customer_id,
    amount: input.amount,
    currency_code: "irr",
    gateway: "jibimo",
    status: "pending",
    payment_reference: walletTopUpReference(),
  }))

  const returnUrl = `${backendUrl()}/payment/wallet/jibimo/callback`
  const jibimo = new MockJibimoClient({ backendPublicUrl: backendUrl() })
  const payment = await jibimo.requestPayment({
    amount: input.amount,
    currencyCode: "irr",
    callbackUrl: returnUrl,
    reference: topUp.payment_reference,
    returnUrl,
    metadata: {
      purpose: "wallet_top_up",
      top_up_id: topUp.id,
      customer_id: input.customer_id,
    },
  })

  const updated = entity(await topUpService.updateWalletTopUps({
    id: topUp.id,
    gateway_transaction_id: payment.trx,
    verification_metadata: {
      payment_url: payment.link,
      raw_request_result: payment.rawResponse,
    },
  }))

  logger.info(`Mock wallet top-up initiated: ${updated.id} amount=${input.amount} customer=${input.customer_id}`)
  return {
    top_up: projectStoreWalletTopUp(updated),
    payment: { redirect_url: payment.link, trx: payment.trx },
  }
}

async function initiateSepTopUp(
  container: MedusaContainer,
  input: { customer_id: string; amount: number; idempotency_key?: string },
): Promise<InitiateWalletTopUpResult> {
  if (!isWalletTopUpSepConfigured()) {
    throw new WalletTopUpHttpError(403, "پرداخت آنلاین سپ در حال حاضر در دسترس نیست.")
  }
  const idempotencyKey = input.idempotency_key?.trim()
  if (!idempotencyKey) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "کلید یکتای درخواست شارژ کیف پول الزامی است.")
  }

  const bounds = walletTopUpSepBounds()
  if (!isValidSepAmount(input.amount, bounds)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      formatSepAmountOutOfRangeMessage(bounds, "wallet_top_up"),
      SEP_AMOUNT_OUT_OF_RANGE_CODE,
    )
  }

  const fixture = fixtureSepEnabled()
  const live = fixture ? null : liveSepWalletTopUpConfig()
  const namespace = fixture ? "fixture" : "live"
  const admissions = container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  const plan = await withCustomerWalletTopUpIssuance(container, input.customer_id, async () => {
    const now = new Date()
    const [existing] = await topUps.listWalletTopUps(
      { customer_id: input.customer_id, idempotency_key: idempotencyKey },
      { take: 1 },
    )

    if (existing) {
      if (existing.gateway !== "sep" || !MathBN.eq(existing.amount, input.amount)) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "کلید یکتای درخواست قبلاً با روش یا مبلغ متفاوت ثبت شده است.",
        )
      }

      const dto = projectStoreWalletTopUp(existing)
      if (
        existing.issuance_state === "credited" ||
        (existing.status === "succeeded" && Boolean(existing.store_credit_transaction_id)) ||
        existing.issuance_state === "verified" ||
        (existing.verified_at !== null && existing.status === "processing") ||
        existing.issuance_state === "terminal_unpaid" ||
        existing.issuance_state === "abandoned_unknown" ||
        existing.issuance_state === "review"
      ) {
        return {
          kind: "return" as const,
          response: {
            top_up: dto,
            payment: { redirect_url: null, trx: existing.gateway_transaction_id ?? null },
          },
        }
      }

      if (existing.issuance_state === "failed" && !existing.gateway_transaction_id && !existing.gateway_link) {
        return { kind: "inline_failure" as const, topUp: dto }
      }

      const legacyUnscheduled = existing.issuance_state === "issued" && !existing.link_issued_at && Boolean(existing.gateway_expected_terminal)
      if (!legacyUnscheduled && !existing.next_check_at && (!existing.issuance_claim_expires_at || existing.issuance_claim_expires_at <= now)) {
        await topUps.updateWalletTopUps({ id: existing.id, next_check_at: now })
      }
      return {
        kind: "return" as const,
        response: {
          top_up: dto,
          payment: { redirect_url: null, trx: existing.gateway_transaction_id ?? null },
        },
      }
    }

    if (!isWalletTopUpSepAdmissionOpen()) {
      throw new WalletTopUpHttpError(403, "شارژ آنلاین سپ برای این حساب در دسترس نیست.")
    }

    const [unresolved] = await topUps.listWalletTopUps(
      { customer_id: input.customer_id, gateway: "sep", active_unresolved: true },
      { take: 1 },
    )
    if (unresolved) {
      return {
        kind: "return" as const,
        response: {
          top_up: projectStoreWalletTopUp(unresolved),
          payment: { redirect_url: null, trx: unresolved.gateway_transaction_id ?? null },
        },
      }
    }

    const { maxRequests, windowMs } = walletTopUpSepRateLimit()
    const recent = await topUps.listWalletTopUps(
      {
        customer_id: input.customer_id,
        gateway: "sep",
        created_at: { $gte: new Date(now.getTime() - windowMs) },
      } as Record<string, unknown>,
      { take: maxRequests },
    )
    if (recent.length >= maxRequests) {
      throw new WalletTopUpHttpError(
        429,
        "تعداد درخواست‌های شارژ کیف پول بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.",
      )
    }

    const claimToken = randomUUID()
    const claimExpiresAt = new Date(now.getTime() + ISSUANCE_CLAIM_LEASE_MS)
    const created = entity(await topUps.createWalletTopUps({
      customer_id: input.customer_id,
      amount: input.amount,
      currency_code: "irr",
      gateway: "sep",
      status: "pending",
      payment_reference: walletTopUpReference(),
      idempotency_key: idempotencyKey,
      issuance_state: "claiming",
      issuance_claim_token: claimToken,
      issuance_claim_expires_at: claimExpiresAt,
      gateway_expected_terminal: live?.terminal ?? null,
      gateway_request_started_at: now,
      next_check_at: claimExpiresAt,
      active_unresolved: true,
    }))

    return {
      kind: "issue" as const,
      topUpId: created.id,
      claimToken,
      startedAt: now,
    }
  })

  if (plan.kind === "return") return plan.response
  if (plan.kind === "inline_failure") {
    throw new WalletTopUpHttpError(
      502,
      SEP_PAYMENT_ISSUANCE_FAILED_MESSAGE_FA,
      { code: SEP_PAYMENT_ISSUANCE_FAILED_CODE, top_up: plan.topUp },
    )
  }

  const { topUpId, claimToken, startedAt } = plan
  try {
    let trx: string
    let link: string
    if (live) {
      const issued = await jibimoClient(live, fetch, resolveSepTerminalLimiter(container)).request(
        input.amount,
        { priority: "request", purpose: "wallet_top_up", deadlineAt: startedAt },
      )
      trx = issued.trx
      link = issued.link
    } else {
      const issued = await fixtureGateway(admissions).request(topUpId, input.amount)
      trx = issued.id
      link = walletFixturePaymentLink(issued.id)
    }

    return await withWalletTopUpAttempt(container, topUpId, async () => {
      const current = await topUps.retrieveWalletTopUp(topUpId)
      const now = new Date()
      const claimValid =
        current.issuance_state === "claiming" &&
        current.issuance_claim_token === claimToken &&
        Boolean(current.issuance_claim_expires_at && current.issuance_claim_expires_at > now)

      if (!claimValid) {
        logger.warn(`Stale SEP wallet top-up issuance worker rejected for ${topUpId}`)
        await topUps.updateWalletTopUps({
          id: topUpId,
          gateway_evidence: recordSepGatewayEvidence(current.gateway_evidence, {
            operation: "request",
            outcome: "stale_claim_rejected",
            trx,
            observed_at: now.toISOString(),
          }),
        })
        return {
          top_up: projectStoreWalletTopUp(current),
          payment: { redirect_url: null, trx: null },
        }
      }

      await claimSepPayableLink(container, {
        namespace,
        gateway_transaction_id: trx,
        payable_link: link,
        purpose: "wallet_top_up",
        attempt_id: topUpId,
      })

      const updated = entity(await topUps.updateWalletTopUps({
        id: topUpId,
        gateway_transaction_id: trx,
        gateway_link: link,
        issuance_state: "issued",
        issuance_claim_token: null,
        issuance_claim_expires_at: null,
        ...sepIssuanceTiming(now),
        gateway_evidence: recordSepGatewayEvidence(current.gateway_evidence, {
          operation: "request",
          state: 0,
          http_status: 200,
          trx,
          amount: input.amount,
          requested_at: startedAt.toISOString(),
          observed_at: now.toISOString(),
        }),
      }))

      return {
        top_up: projectStoreWalletTopUp(updated),
        payment: { redirect_url: link, trx },
      }
    })
  } catch (error) {
    const gatewayError = error instanceof SepGatewayError ? error : null
    const definitiveFailure = isDefinitiveSepIssuanceFailure(gatewayError)

    const outcome = await withWalletTopUpAttempt(container, topUpId, async () => {
      const current = await topUps.retrieveWalletTopUp(topUpId)
      const now = new Date()
      if (current.issuance_state !== "claiming" || current.issuance_claim_token !== claimToken) {
        return {
          kind: "return" as const,
          response: {
            top_up: projectStoreWalletTopUp(current),
            payment: { redirect_url: null, trx: current.gateway_transaction_id ?? null },
          },
        }
      }

      const observation = {
        operation: "request",
        requested_at: startedAt.toISOString(),
        observed_at: now.toISOString(),
        outcome: gatewayError?.outcome ?? "unknown",
        http_status: gatewayError?.status ?? null,
        failure_category: gatewayError?.category ?? "unknown",
        request_not_sent: gatewayError?.requestNotSent ?? false,
        ...(gatewayError?.errors ? { errors: gatewayError.errors } : {}),
      }
      logger.warn(`SEP wallet top-up link issuance error ${JSON.stringify({ top_up_id: topUpId, ...observation })}`)

      if (definitiveFailure && !current.gateway_transaction_id && !current.gateway_link) {
        const failed = entity(await topUps.updateWalletTopUps({
          id: topUpId,
          status: "failed",
          issuance_state: "failed",
          issuance_claim_token: null,
          issuance_claim_expires_at: null,
          active_unresolved: false,
          next_check_at: null,
          failure_reason: "gateway_issuance_failed",
          gateway_evidence: recordSepGatewayEvidence(current.gateway_evidence, observation),
        }))
        return { kind: "inline_failure" as const, topUp: projectStoreWalletTopUp(failed) }
      }

      const claimConflict = error instanceof MedusaError && error.type === MedusaError.Types.CONFLICT
      const pending = entity(await topUps.updateWalletTopUps({
        id: topUpId,
        ...(claimConflict ? {
          issuance_state: "review", status: "processing", failure_reason: "transaction_claim_conflict",
          issuance_claim_token: null, issuance_claim_expires_at: null, next_check_at: null,
        } : { next_check_at: now }),
        gateway_evidence: recordSepGatewayEvidence(current.gateway_evidence, observation),
      }))
      return {
        kind: "return" as const,
        response: {
          top_up: projectStoreWalletTopUp(pending),
          payment: { redirect_url: null, trx: pending.gateway_transaction_id ?? null },
        },
      }
    })

    if (outcome.kind === "inline_failure") {
      throw new WalletTopUpHttpError(
        502,
        SEP_PAYMENT_ISSUANCE_FAILED_MESSAGE_FA,
        { code: SEP_PAYMENT_ISSUANCE_FAILED_CODE, top_up: outcome.topUp },
      )
    }
    return outcome.response
  }
}

export async function initiateWalletTopUp(
  container: MedusaContainer,
  input: InitiateWalletTopUpInput,
): Promise<InitiateWalletTopUpResult> {
  if (input.method === "sep") {
    return initiateSepTopUp(container, input)
  }
  return initiateMockTopUp(container, input)
}

export type InitiateWalletTopUpWorkflowOutput =
  | { ok: true; status: 200; body: InitiateWalletTopUpResult }
  | { ok: false; status: number; body: Record<string, unknown> }

const initiateWalletTopUpStep = createStep(
  "initiate-wallet-top-up-step",
  async (input: InitiateWalletTopUpInput, { container }) => {
    try {
      const result = await initiateWalletTopUp(container, input)
      if (input.method === "sep" && !result.payment.redirect_url) {
        const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
        const attempt = await topUps.retrieveWalletTopUp(result.top_up.id)
        if (attempt.active_unresolved) {
          const body = sepPaymentAttemptBlocked(attempt.id,
            attempt.issuance_state === "issued" && attempt.next_check_at ? attempt.link_expires_at : null)
          return new StepResponse<InitiateWalletTopUpWorkflowOutput>({ ok: false, status: 409, body })
        }
      }
      return new StepResponse<InitiateWalletTopUpWorkflowOutput>({
        ok: true,
        status: 200,
        body: result,
      })
    } catch (error) {
      if (error instanceof WalletTopUpHttpError) {
        return new StepResponse<InitiateWalletTopUpWorkflowOutput>({
          ok: false,
          status: error.status,
          body: {
            message: error.message,
            ...(error.data ?? {}),
          },
        })
      }
      throw error
    }
  },
)

export const initiateWalletTopUpWorkflow = createWorkflow(
  "initiate-wallet-top-up",
  (input: InitiateWalletTopUpInput) => new WorkflowResponse(initiateWalletTopUpStep(input)),
)

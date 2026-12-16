import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import { z } from "zod"

import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import {
  resolveWalletTopUpAdjustmentPermissions,
  WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
} from "../../modules/wallet-top-up/adjustment-permissions"
import type WalletTopUpService from "../../modules/wallet-top-up/service"

export const ADMIN_WALLET_TOP_UP_STATUSES = [
  "pending",
  "processing",
  "succeeded",
  "failed",
  "cancelled",
] as const

export const ADMIN_WALLET_TOP_UP_DEFAULT_LIMIT = 25
export const ADMIN_WALLET_TOP_UP_MAX_LIMIT = 50

const strictIntQuery = (min: number, max: number | null, fallback: number) =>
  z.preprocess(
    (value) => (value === undefined ? String(fallback) : value),
    z
      .string()
      .regex(/^(0|[1-9]\d*)$/)
      .transform((value) => Number(value))
      .refine((value) => Number.isSafeInteger(value) && value >= min && (max === null || value <= max)),
  )

export const adminWalletTopUpListQuery = z
  .object({
    q: z.string().trim().min(1).max(128).optional(),
    status: z.enum(ADMIN_WALLET_TOP_UP_STATUSES).optional(),
    limit: strictIntQuery(1, ADMIN_WALLET_TOP_UP_MAX_LIMIT, ADMIN_WALLET_TOP_UP_DEFAULT_LIMIT),
    offset: strictIntQuery(0, null, 0),
  })
  .strict()

export type AdminWalletTopUpListQuery = z.infer<typeof adminWalletTopUpListQuery>

export type AdminWalletTopUpItem = {
  id: string
  customer_id: string
  amount: number
  currency_code: string
  gateway: string
  status: string
  issuance_state: string | null
  payment_reference: string
  gateway_transaction_id: string | null
  bank_tracking_code: string | null
  store_credit_account_id: string | null
  store_credit_transaction_id: string | null
  failure_reason: string | null
  verified_amount: number | null
  verified_at: string | null
  processed_at: string | null
  created_at: string | null
  reviews: Array<{
    id: string
    status: string
    discrepancy_key: string
    source: string
    summary: string | null
    decision_id: string | null
    decision_type: string | null
    approved_amount: number | null
    operator_id: string | null
    reason: string | null
    evidence_reference: string | null
    store_credit_account_id: string | null
    store_credit_transaction_id: string | null
    resolved_at: string | null
    created_at: string | null
  }>
}

export type AdminWalletTopUpsResponse = {
  top_ups: AdminWalletTopUpItem[]
  count: number
  limit: number
  offset: number
  can_adjust: boolean
  adjustment_access_message: string | null
}

export async function listAdminWalletTopUps(
  container: MedusaContainer,
  actorId: string | undefined,
  input: AdminWalletTopUpListQuery,
  actorType?: string | null,
): Promise<AdminWalletTopUpsResponse> {
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const filters: Record<string, unknown> = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.q
      ? {
          $or: [
            { id: input.q },
            { customer_id: input.q },
            { payment_reference: input.q },
            { gateway_transaction_id: input.q },
            { bank_tracking_code: input.q },
            { store_credit_transaction_id: input.q },
          ],
        }
      : {}),
  }

  const [rows, count] = await topUps.listAndCountWalletTopUps(
    filters,
    {
      skip: input.offset,
      take: input.limit,
      order: { created_at: "DESC", id: "DESC" },
    } as Record<string, unknown>,
  )

  const topUpIds = rows.map((row) => row.id)
  const reviews = topUpIds.length
    ? await topUps.listWalletTopUpDiscrepancyReviews(
        { top_up_id: topUpIds },
        { order: { created_at: "DESC", id: "DESC" } } as Record<string, unknown>,
      )
    : []

  const reviewsByTopUp = new Map<string, AdminWalletTopUpItem["reviews"]>()
  for (const review of reviews) {
    const list = reviewsByTopUp.get(review.top_up_id) ?? []
    list.push({
      id: review.id,
      status: review.status,
      discrepancy_key: review.discrepancy_key,
      source: review.source,
      summary: review.summary ?? null,
      decision_id: review.decision_id ?? null,
      decision_type: review.decision_type ?? null,
      approved_amount:
        review.approved_amount === null || review.approved_amount === undefined
          ? null
          : MathBN.convert(review.approved_amount).toNumber(),
      operator_id: review.operator_id ?? null,
      reason: review.reason ?? null,
      evidence_reference: review.evidence_reference ?? null,
      store_credit_account_id: review.store_credit_account_id ?? null,
      store_credit_transaction_id: review.store_credit_transaction_id ?? null,
      resolved_at: review.resolved_at ? new Date(review.resolved_at).toISOString() : null,
      created_at: (review as { created_at?: Date | string }).created_at
        ? new Date((review as { created_at: Date | string }).created_at).toISOString()
        : null,
    })
    reviewsByTopUp.set(review.top_up_id, list)
  }

  const items: AdminWalletTopUpItem[] = rows.map((row) => ({
    id: row.id,
    customer_id: row.customer_id,
    amount: MathBN.convert(row.amount).toNumber(),
    currency_code: row.currency_code,
    gateway: row.gateway,
    status: row.status,
    issuance_state: row.issuance_state ?? null,
    payment_reference: row.payment_reference,
    gateway_transaction_id: row.gateway_transaction_id ?? null,
    bank_tracking_code: row.bank_tracking_code ?? null,
    store_credit_account_id: row.store_credit_account_id ?? null,
    store_credit_transaction_id: row.store_credit_transaction_id ?? null,
    failure_reason: row.failure_reason ?? null,
    verified_amount:
      row.verified_amount === null || row.verified_amount === undefined
        ? null
        : MathBN.convert(row.verified_amount).toNumber(),
    verified_at: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    processed_at: row.processed_at ? new Date(row.processed_at).toISOString() : null,
    created_at: (row as { created_at?: Date | string }).created_at
      ? new Date((row as { created_at: Date | string }).created_at).toISOString()
      : null,
    reviews: reviewsByTopUp.get(row.id) ?? [],
  }))

  const permissions = await resolveWalletTopUpAdjustmentPermissions(
    container,
    actorId,
    actorType,
  )

  return {
    top_ups: items,
    count,
    limit: input.limit,
    offset: input.offset,
    can_adjust: permissions.can_adjust,
    adjustment_access_message: permissions.can_adjust ? null : WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
  }
}

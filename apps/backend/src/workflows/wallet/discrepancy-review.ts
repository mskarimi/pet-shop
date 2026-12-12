import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService, ModuleAccountTransaction } from "@medusajs/loyalty-plugin/types"
import { z } from "zod"

import { toNumber } from "../../api/store/wallet-helpers"
import { WALLET_TOP_UP_MODULE } from "../../modules/wallet-top-up"
import type WalletTopUpService from "../../modules/wallet-top-up/service"
import { withCustomerWallet, withWalletTopUpAttempt } from "../../modules/wallet-top-up/wallet-lock"

export const WALLET_TOP_UP_ADJUSTMENT_REFERENCE = "wallet_top_up_adjustment"

export const openWalletTopUpDiscrepancyInput = z.object({
  discrepancy_key: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
  source: z.string().trim().min(1).max(64),
  summary: z.string().trim().min(1).max(500).optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
})

export const resolveWalletTopUpDiscrepancyInput = z.object({
  decision_type: z.enum(["no_adjustment", "credit", "debit"]),
  amount: z.number().int().positive().optional(),
  reason: z.string().trim().min(1).max(500),
  evidence_reference: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/),
}).superRefine((value, ctx) => {
  if (value.decision_type === "no_adjustment" && value.amount !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["amount"],
      message: "Amount must be omitted when closing without adjustment.",
    })
  }
  if ((value.decision_type === "credit" || value.decision_type === "debit") && value.amount === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["amount"],
      message: "Positive integer Rial amount is required for credit or debit adjustments.",
    })
  }
})

const entity = <T>(value: T | T[]): T => Array.isArray(value) ? value[0] : value

async function findAdjustmentTransaction(
  storeCredit: IStoreCreditModuleService,
  decisionId: string,
  expectedType: "credit" | "debit",
  accountId: string,
  amount: number,
): Promise<ModuleAccountTransaction | null> {
  const filter = {
    reference: WALLET_TOP_UP_ADJUSTMENT_REFERENCE,
    reference_id: decisionId,
    type: expectedType,
  }
  const rows = await storeCredit.listAccountTransactions(
    filter as typeof filter & Parameters<IStoreCreditModuleService["listAccountTransactions"]>[0],
  )
  const matches = rows.filter(
    (entry) => entry.reference === WALLET_TOP_UP_ADJUSTMENT_REFERENCE && entry.reference_id === decisionId,
  )
  if (matches.length === 0) return null
  const entry = matches[0]
  if (
    matches.length !== 1 ||
    entry.type !== expectedType ||
    entry.account_id !== accountId ||
    !MathBN.eq(entry.amount, amount)
  ) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      "تراکنش تعدیل کیف پول با تصمیم ثبت‌شده مطابقت ندارد و نیازمند بررسی است.",
    )
  }
  return entry
}

export async function ensureWalletTopUpDiscrepancyReview(
  topUps: WalletTopUpService,
  topUp: { id: string; customer_id: string; currency_code: string },
  input: {
    discrepancy_key: string
    source: string
    summary?: string | null
    evidence?: Record<string, unknown> | null
  },
) {
  const [existingForKey] = await topUps.listWalletTopUpDiscrepancyReviews(
    { top_up_id: topUp.id, discrepancy_key: input.discrepancy_key },
    { take: 1 },
  )
  if (existingForKey) return existingForKey

  const [active] = await topUps.listWalletTopUpDiscrepancyReviews(
    { top_up_id: topUp.id, status: ["open", "insufficient_balance"] },
    { take: 1 },
  )
  if (active) return active

  try {
    const created = await topUps.createWalletTopUpDiscrepancyReviews({
      top_up_id: topUp.id,
      customer_id: topUp.customer_id,
      currency_code: topUp.currency_code,
      status: "open",
      discrepancy_key: input.discrepancy_key,
      source: input.source,
      summary: input.summary ?? null,
      evidence: input.evidence ?? null,
    })
    return entity(created)
  } catch {
    const [raced] = await topUps.listWalletTopUpDiscrepancyReviews(
      { top_up_id: topUp.id, status: ["open", "insufficient_balance"] },
      { take: 1 },
    )
    if (raced) return raced
    throw new MedusaError(MedusaError.Types.CONFLICT, "امکان ثبت پرونده مغایرت جدید وجود ندارد.")
  }
}

export async function openWalletTopUpDiscrepancyReview(
  container: MedusaContainer,
  input: {
    top_up_id: string
    discrepancy_key: string
    source: string
    summary?: string | null
    evidence?: Record<string, unknown> | null
  },
) {
  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  return withWalletTopUpAttempt(container, input.top_up_id, async () => {
    const topUp = await topUps.retrieveWalletTopUp(input.top_up_id)
    return ensureWalletTopUpDiscrepancyReview(topUps, topUp, input)
  })
}

export async function resolveWalletTopUpDiscrepancyReview(
  container: MedusaContainer,
  input: {
    top_up_id: string
    review_id: string
    operator_id: string
    decision_type: "no_adjustment" | "credit" | "debit"
    amount?: number
    reason: string
    evidence_reference: string
  },
) {
  const parsed = resolveWalletTopUpDiscrepancyInput.safeParse({
    decision_type: input.decision_type,
    amount: input.amount,
    reason: input.reason,
    evidence_reference: input.evidence_reference,
  })
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "اطلاعات تصمیم بررسی مغایرت معتبر نیست.")
  }

  const topUps = container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
  const storeCredit = container.resolve<IStoreCreditModuleService>("store_credit")
  const initialTopUp = await topUps.retrieveWalletTopUp(input.top_up_id)

  return withWalletTopUpAttempt(container, initialTopUp.id, () =>
    withCustomerWallet(container, initialTopUp.customer_id, initialTopUp.currency_code, async () => {
      const topUp = await topUps.retrieveWalletTopUp(initialTopUp.id)
      const review = await topUps.retrieveWalletTopUpDiscrepancyReview(input.review_id)
      if (review.top_up_id !== topUp.id) {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "پرونده مغایرت برای این شارژ کیف پول یافت نشد.")
      }
      if (topUp.currency_code !== "irr") {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "تعدیل فقط برای کیف پول ریالی مجاز است.")
      }

      const requestedAmount = parsed.data.amount ?? null
      const existingAmount = review.approved_amount === null || review.approved_amount === undefined
        ? null
        : MathBN.convert(review.approved_amount).toNumber()

      const isFinalized =
        review.status === "resolved_no_adjustment" || review.status === "resolved_adjusted"

      if (isFinalized) {
        const sameDecision =
          review.decision_type === parsed.data.decision_type &&
          existingAmount === requestedAmount &&
          review.reason === parsed.data.reason &&
          review.evidence_reference === parsed.data.evidence_reference
        if (sameDecision) {
          return { review, replayed: true }
        }
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "این پرونده مغایرت قبلاً نهایی شده است و با تصمیم متفاوت قابل تغییر نیست.",
        )
      }

      if (review.status === "insufficient_balance" && review.decision_id) {
        const retryingSameDebit =
          review.decision_type === "debit" &&
          parsed.data.decision_type === "debit" &&
          existingAmount === requestedAmount &&
          review.reason === parsed.data.reason &&
          review.evidence_reference === parsed.data.evidence_reference
        const closingWithoutAdjustment = parsed.data.decision_type === "no_adjustment"
        if (!retryingSameDebit && !closingWithoutAdjustment) {
          throw new MedusaError(
            MedusaError.Types.CONFLICT,
            "برای پرونده با موجودی ناکافی فقط تکرار همان تصمیم کسر یا بستن بدون تعدیل مجاز است.",
          )
        }
      } else if (review.decision_id) {
        const matchesPersisted =
          review.decision_type === parsed.data.decision_type &&
          existingAmount === requestedAmount
        if (!matchesPersisted) {
          throw new MedusaError(
            MedusaError.Types.CONFLICT,
            "تصمیم قبلی این پرونده ثبت شده و نیازمند تکرار همان تصمیم است.",
          )
        }
      }

      if (parsed.data.decision_type === "no_adjustment") {
        const updated = entity(await topUps.updateWalletTopUpDiscrepancyReviews({
          id: review.id,
          status: "resolved_no_adjustment",
          decision_id: review.decision_id ?? `wtuadj_${randomUUID()}`,
          decision_type: "no_adjustment",
          approved_amount: null,
          operator_id: input.operator_id,
          reason: parsed.data.reason,
          evidence_reference: parsed.data.evidence_reference,
          resolved_at: new Date(),
        }))
        return { review: updated, replayed: false }
      }

      const amount = requestedAmount!
      const direction = parsed.data.decision_type
      const [existingAccount] = await storeCredit.listStoreCreditAccounts(
        { customer_id: topUp.customer_id, currency_code: topUp.currency_code },
        { take: 1 },
      )
      const account = existingAccount ?? (
        direction === "credit"
          ? await storeCredit.createStoreCreditAccounts({
              customer_id: topUp.customer_id,
              currency_code: topUp.currency_code,
            })
          : null
      )

      const decisionId = review.decision_id ?? `wtuadj_${randomUUID()}`
      const persistedDecision = entity(await topUps.updateWalletTopUpDiscrepancyReviews({
        id: review.id,
        decision_id: decisionId,
        decision_type: direction,
        approved_amount: amount,
        operator_id: input.operator_id,
        reason: parsed.data.reason,
        evidence_reference: parsed.data.evidence_reference,
        store_credit_account_id: account?.id ?? null,
      }))

      if (account) {
        const existingTx = await findAdjustmentTransaction(
          storeCredit,
          decisionId,
          direction,
          account.id,
          amount,
        )
        if (existingTx) {
          const finalized = entity(await topUps.updateWalletTopUpDiscrepancyReviews({
            id: persistedDecision.id,
            status: "resolved_adjusted",
            store_credit_account_id: account.id,
            store_credit_transaction_id: existingTx.id,
            resolved_at: new Date(),
          }))
          return { review: finalized, replayed: false }
        }
      }

      if (direction === "debit") {
        const balance = account
          ? toNumber((await storeCredit.retrieveAccountStats({ account_id: account.id })).balance)
          : 0
        if (!account || balance < amount) {
          await topUps.updateWalletTopUpDiscrepancyReviews({
            id: persistedDecision.id,
            status: "insufficient_balance",
            decision_id: decisionId,
            decision_type: "debit",
            approved_amount: amount,
            store_credit_account_id: account?.id ?? null,
          })
          throw new MedusaError(
            MedusaError.Types.CONFLICT,
            "موجودی کیف پول برای کسر مبلغ تاییدشده کافی نیست.",
          )
        }
      }

      const targetAccount = account!
      const note = `${WALLET_TOP_UP_ADJUSTMENT_REFERENCE}:${topUp.id}:${parsed.data.evidence_reference}`
      try {
        if (direction === "credit") {
          await storeCredit.creditAccounts([{
            account_id: targetAccount.id,
            amount,
            reference: WALLET_TOP_UP_ADJUSTMENT_REFERENCE,
            reference_id: decisionId,
            note,
          }])
        } else {
          await storeCredit.debitAccounts([{
            account_id: targetAccount.id,
            amount,
            reference: WALLET_TOP_UP_ADJUSTMENT_REFERENCE,
            reference_id: decisionId,
            note,
          }])
        }
      } catch {
        // Recover original committed entry if the ledger committed before throwing/timing out.
      }

      const committed = await findAdjustmentTransaction(
        storeCredit,
        decisionId,
        direction,
        targetAccount.id,
        amount,
      )
      if (!committed) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "ثبت تعدیل در دفتر کل کیف پول تایید نشد و نیازمند بررسی است.",
        )
      }

      const finalized = entity(await topUps.updateWalletTopUpDiscrepancyReviews({
        id: persistedDecision.id,
        status: "resolved_adjusted",
        store_credit_account_id: targetAccount.id,
        store_credit_transaction_id: committed.id,
        resolved_at: new Date(),
      }))
      return { review: finalized, replayed: false }
    }),
  )
}

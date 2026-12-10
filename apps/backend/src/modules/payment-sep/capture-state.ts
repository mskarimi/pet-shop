import { MathBN } from "@medusajs/framework/utils"
import type { PaymentDTO } from "@medusajs/framework/types"

export const SEP_PROVIDER_ID = "pp_sep_sep"

type ExpectedPayment = {
  collectionId: string
  sessionId: string
  amount: number
}

type Capture = Pick<NonNullable<PaymentDTO["captures"]>[number], "amount"> & {
  id?: string
  payment_id?: string
  payment?: { id: string }
}
type PaymentWithCaptures = Pick<PaymentDTO,
  "id" | "payment_collection_id" | "provider_id" | "currency_code" | "amount" | "captured_at" | "canceled_at"
> & {
  payment_session_id?: string
  payment_session?: { id: string }
  captures?: Capture[]
}

export function classifySepCapture(payments: PaymentWithCaptures[], expected: ExpectedPayment) {
  const [payment] = payments
  if (
    payments.length !== 1
    || (payment.payment_session_id ?? payment.payment_session?.id) !== expected.sessionId
    || payment.payment_collection_id !== expected.collectionId
    || payment.provider_id !== SEP_PROVIDER_ID
    || payment.currency_code !== "irr"
    || !Number.isSafeInteger(expected.amount)
    || expected.amount <= 0
    || !MathBN.eq(payment.amount, expected.amount)
    || payment.canceled_at
    || !Array.isArray(payment.captures)
  ) return { state: "review" } as const

  const [capture] = payment.captures
  if (payment.captures.length === 0 && !payment.captured_at) return { state: "uncaptured", payment } as const
  if (
    payment.captures.length === 1
    && (capture.payment_id ?? capture.payment?.id) === payment.id
    && MathBN.eq(capture.amount, expected.amount)
  ) return { state: "captured", payment, capture } as const

  return { state: "review" } as const
}

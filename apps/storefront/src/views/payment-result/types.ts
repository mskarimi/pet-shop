export type PaymentResultStatus =
  | "success"
  | "failed"
  | "canceled"
  | "expired"
  | "pending"
  | "unknown"

export type PaymentResultPayment = {
  provider: string
  amount: number | null
  currency_code: string | null
  reference_id: string | null
  tracking_id: string | null
  order_id: string | null
}

export type PaymentResultResponse = {
  success: boolean
  status: PaymentResultStatus
  message: string
  payment?: PaymentResultPayment
}

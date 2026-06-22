export type PaymentResultStatus = "success" | "failed" | "canceled" | "expired" | "pending" | "unknown"

export const PAYMENT_RESULT_MESSAGES_FA = {
  success: "پرداخت با موفقیت انجام شد.",
  failed: "پرداخت ناموفق بود.",
  canceled: "پرداخت توسط کاربر لغو شد.",
  expired: "مهلت تایید پرداخت منقضی شده است.",
  pending: "وضعیت پرداخت در حال بررسی است.",
  unknown: "وضعیت پرداخت مشخص نیست.",
} as const

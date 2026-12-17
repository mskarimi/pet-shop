export type PaymentResultStatus =
  | "success"
  | "failed"
  | "canceled"
  | "expired"
  | "pending"
  | "unknown"
  | "wallet_credited"
  | "review"
  | "unpaid"

export const PAYMENT_RESULT_EXPIRED_UNPAID_MESSAGE_FA = "مهلت پرداخت به پایان رسید و سفارشی ثبت نشد."

export const PAYMENT_RESULT_MESSAGES_FA: Record<PaymentResultStatus, string> = {
  success: "پرداخت با موفقیت انجام شد.",
  failed: "پرداخت ناموفق بود.",
  canceled: "پرداخت توسط کاربر لغو شد.",
  expired: "مهلت تایید پرداخت منقضی شده است.",
  pending: "وضعیت پرداخت در حال بررسی است.",
  unknown: "وضعیت پرداخت مشخص نیست.",
  wallet_credited: "مبلغ پرداخت به کیف پول شما واریز شد.",
  review: "پرداخت نیازمند بررسی است.",
  unpaid: "تأیید نهایی پرداخت انجام نشد و سفارش به‌عنوان پرداخت‌نشده لغو گردید.",
}

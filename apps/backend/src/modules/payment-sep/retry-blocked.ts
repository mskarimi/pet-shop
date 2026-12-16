export function sepPaymentAttemptBlocked(attemptId: string, expiresAt: Date | null, now = new Date()) {
  const wait = expiresAt ? Math.ceil((expiresAt.getTime() + 60_000 - now.getTime()) / 1000) : 0
  return {
    code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
    attempt_id: attemptId,
    retry_wait_seconds: wait > 0 ? wait : null,
    message: wait > 0
      ? `پرداخت قبلی تا ${new Intl.NumberFormat("fa-IR").format(wait)} ثانیه دیگر بررسی می‌شود.`
      : "نتیجه پرداخت قبلی هنوز مشخص نیست. لطفاً کمی بعد دوباره تلاش کنید.",
  }
}

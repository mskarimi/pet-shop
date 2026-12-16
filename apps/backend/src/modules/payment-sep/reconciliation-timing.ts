export const SEP_INQUIRY_SLOT_LIMIT = 3
export const SEP_INQUIRY_RECOVERY_MS = 30_000
const minute = 60_000
const unpaidInquiryDelay = 11 * minute
export const SEP_VERIFY_WINDOW_MS = 30 * minute

export function sepVerifyDeadline(callbackReceivedAt: Date | string | null | undefined): Date | null {
  if (!callbackReceivedAt) return null
  const ms = callbackReceivedAt instanceof Date ? callbackReceivedAt.getTime() : Date.parse(callbackReceivedAt)
  return Number.isFinite(ms) ? new Date(ms + SEP_VERIFY_WINDOW_MS) : null
}

export function isWithinSepVerifyWindow(callbackReceivedAt: Date | string | null | undefined, at: Date): boolean {
  const deadline = sepVerifyDeadline(callbackReceivedAt)
  return deadline !== null && at.getTime() < deadline.getTime()
}

export function sepIssuanceTiming(issuedAt: Date) {
  return {
    link_issued_at: issuedAt,
    link_expires_at: new Date(issuedAt.getTime() + 10 * minute),
    next_check_at: new Date(issuedAt.getTime() + unpaidInquiryDelay),
  }
}

export function sepNextInquiry(observedAt: Date, expiresAt: Date | null, retryAfterMs = 0) {
  return new Date(Math.max(
    observedAt.getTime() + Math.max(15_000, retryAfterMs),
    expiresAt ? expiresAt.getTime() + minute : 0,
  ))
}

export function recordedSepIssuance(
  evidence: Record<string, unknown> | null, trx: string,
): Date | null {
  const observations: unknown[] = Array.isArray(evidence?.history) ? evidence.history : [evidence]
  const matches = observations.filter((item): item is Record<string, unknown> =>
    Boolean(item && typeof item === "object" && "operation" in item && item.operation === "request" &&
      "trx" in item && item.trx === trx && "http_status" in item && item.http_status === 200 &&
      "state" in item && item.state === 0))
  if (matches.length !== 1 || typeof matches[0].observed_at !== "string") return null
  const recordedAt = new Date(matches[0].observed_at)
  return Number.isFinite(recordedAt.getTime()) ? recordedAt : null
}

export function isExpiredUnpaidInquiry(
  issuedAt: Date | null, startedAt: Date,
  evidence: { status?: unknown; state?: unknown },
) {
  return issuedAt !== null && startedAt.getTime() >= issuedAt.getTime() + unpaidInquiryDelay &&
    evidence.status === 0 && evidence.state === 0
}

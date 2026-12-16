import { ApiError } from "../errors"

export const SEP_PAYMENT_ISSUANCE_FAILED_CODE = "SEP_PAYMENT_ISSUANCE_FAILED"

export type SepBlockedRetry = {
  status: "sep_blocked"
  waitSeconds: number | null
}

export function isSepIssuanceFailedError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 502 &&
    error.code === SEP_PAYMENT_ISSUANCE_FAILED_CODE
  )
}

export function parseSepBlockedRetry(error: unknown): SepBlockedRetry | null {
  if (!(error instanceof ApiError) || error.status !== 409 || error.code !== "SEP_PAYMENT_ATTEMPT_BLOCKED") {
    return null
  }
  const payload = error.details
  if (!payload || typeof payload !== "object" || !("retry_wait_seconds" in payload)) return null
  const seconds = payload.retry_wait_seconds
  return {
    status: "sep_blocked",
    waitSeconds: typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null,
  }
}

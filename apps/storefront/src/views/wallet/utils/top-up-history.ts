import type { WalletTopUp, WalletTopUpStatus } from "@lib/api/services/wallet"

export type WalletTopUpHistoryStatus = WalletTopUpStatus | "unknown"

const KNOWN_TOP_UP_STATUSES: ReadonlySet<WalletTopUpStatus> = new Set([
  "pending",
  "processing",
  "succeeded",
  "failed",
  "cancelled",
])

export function normalizeWalletTopUpHistoryStatus(
  status: unknown,
): WalletTopUpHistoryStatus {
  if (
    typeof status === "string" &&
    KNOWN_TOP_UP_STATUSES.has(status as WalletTopUpStatus)
  ) {
    return status as WalletTopUpStatus
  }

  return "unknown"
}

export function getWalletTopUpHistoryDateSource(
  topUp: Pick<WalletTopUp, "created_at" | "processed_at">,
): string | null {
  const createdAt = topUp.created_at?.trim()
  if (createdAt) {
    return createdAt
  }

  const processedAt = topUp.processed_at?.trim()
  return processedAt || null
}

export function getWalletTopUpGatewayKey(
  gateway: unknown,
): "sep" | "jibimo" | null {
  if (gateway === "sep" || gateway === "jibimo") {
    return gateway
  }

  return null
}

export function getOptionalTrimmedText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null
  }

  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

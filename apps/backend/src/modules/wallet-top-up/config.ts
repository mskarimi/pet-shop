import { isMockWalletTopUpEnabled } from "../payment-jibimo/config"
import { narrowSepAmountBounds } from "../payment-sep/amount-policy"
import { fixtureSepEnabled } from "../payment-sep/fixture-gateway"
import { liveSepEnabled } from "../payment-sep/jibimo-client"

const parseIdList = (value: string | undefined): Set<string> =>
  new Set(
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  )

export function walletTopUpSepBounds() {
  return narrowSepAmountBounds(
    process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT,
    process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT,
  )
}

export function isWalletTopUpSepConfigured() {
  return fixtureSepEnabled() || liveSepEnabled()
}

export function isWalletTopUpSepPaused() {
  return process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED === "true"
}

export function isWalletTopUpSepAdmissionOpen() {
  return !isWalletTopUpSepPaused() && (
    fixtureSepEnabled() ||
    (liveSepEnabled() && process.env.WALLET_TOP_UP_SEP_LIVE_ADMISSION === "true")
  )
}

export function walletTopUpSepRateLimit() {
  const rawMax = Number(process.env.WALLET_TOP_UP_SEP_RATE_LIMIT_MAX ?? "")
  const rawWindow = Number(process.env.WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS ?? "")
  return {
    maxRequests: Number.isSafeInteger(rawMax) && rawMax > 0 ? rawMax : 10,
    windowMs: Number.isSafeInteger(rawWindow) && rawWindow > 0 ? rawWindow : 600_000,
  }
}

export function isWalletAdjustmentOperator(actorId?: string | null) {
  if (!actorId) return false
  return parseIdList(process.env.WALLET_ADJUSTMENT_OPERATOR_IDS).has(actorId)
}

export function walletTopUpMethods() {
  const { minAmount, maxAmount } = walletTopUpSepBounds()
  return {
    sep: {
      enabled: isWalletTopUpSepConfigured(),
      eligible: isWalletTopUpSepAdmissionOpen(),
      min_amount: minAmount,
      max_amount: maxAmount,
    },
    mock: {
      enabled: isMockWalletTopUpEnabled(),
    },
  }
}

import type { WalletTopUpMethod } from "@lib/api/services/wallet"
import { onlyNumberValue } from "@lib/utils"

export type SepTopUpBounds = {
  minAmount: number
  maxAmount: number
}

export type ParsedWalletTopUpAmount =
  | { valid: true; reason: null; rialAmount: number }
  | {
      valid: false
      reason: "empty" | "invalid_positive" | "out_of_range"
      rialAmount: null
    }

export type WalletTopUpAmountEvaluation = {
  canSubmit: boolean
  rialAmount: number | null
  reason:
    | "empty"
    | "invalid_positive"
    | "out_of_range"
    | "below_min"
    | "above_max"
    | "bounds_unavailable"
    | "method_unavailable"
    | null
}

export function extractSepTopUpBounds(
  sep?: { min_amount?: number; max_amount?: number } | null,
): SepTopUpBounds | null {
  if (!sep) return null
  const minAmount = sep.min_amount
  const maxAmount = sep.max_amount
  if (
    typeof minAmount !== "number" ||
    !Number.isSafeInteger(minAmount) ||
    minAmount <= 0 ||
    typeof maxAmount !== "number" ||
    !Number.isSafeInteger(maxAmount) ||
    maxAmount < minAmount
  ) {
    return null
  }
  return { minAmount, maxAmount }
}

export function getRepresentableTomanBoundsInRial(bounds: SepTopUpBounds): {
  minRial: number
  maxRial: number
} {
  return {
    minRial: Math.ceil(bounds.minAmount / 10) * 10,
    maxRial: Math.floor(bounds.maxAmount / 10) * 10,
  }
}

export function parseWalletTopUpTomanToRial(
  rawInput: string,
): ParsedWalletTopUpAmount {
  const normalized = onlyNumberValue(rawInput)
  if (!normalized) {
    return { valid: false, reason: "empty", rialAmount: null }
  }

  const tomanAmount = Number(normalized)
  if (!Number.isSafeInteger(tomanAmount) || tomanAmount <= 0) {
    return { valid: false, reason: "invalid_positive", rialAmount: null }
  }

  const rialAmount = tomanAmount * 10
  if (!Number.isSafeInteger(rialAmount)) {
    return { valid: false, reason: "out_of_range", rialAmount: null }
  }

  return { valid: true, reason: null, rialAmount }
}

export function evaluateWalletTopUpAmount(
  rawInput: string,
  activeMethod: WalletTopUpMethod | null,
  sepBounds: SepTopUpBounds | null,
): WalletTopUpAmountEvaluation {
  const parsed = parseWalletTopUpTomanToRial(rawInput)

  if (!activeMethod) {
    return {
      canSubmit: false,
      rialAmount: parsed.rialAmount,
      reason: parsed.valid ? "method_unavailable" : parsed.reason,
    }
  }

  if (activeMethod === "sep") {
    if (!sepBounds) {
      return {
        canSubmit: false,
        rialAmount: parsed.rialAmount,
        reason: "bounds_unavailable",
      }
    }
    if (!parsed.valid) {
      return {
        canSubmit: false,
        rialAmount: null,
        reason: parsed.reason,
      }
    }
    if (parsed.rialAmount < sepBounds.minAmount) {
      return {
        canSubmit: false,
        rialAmount: parsed.rialAmount,
        reason: "below_min",
      }
    }
    if (parsed.rialAmount > sepBounds.maxAmount) {
      return {
        canSubmit: false,
        rialAmount: parsed.rialAmount,
        reason: "above_max",
      }
    }
    return {
      canSubmit: true,
      rialAmount: parsed.rialAmount,
      reason: null,
    }
  }

  if (!parsed.valid) {
    return {
      canSubmit: false,
      rialAmount: null,
      reason: parsed.reason,
    }
  }

  return {
    canSubmit: true,
    rialAmount: parsed.rialAmount,
    reason: null,
  }
}

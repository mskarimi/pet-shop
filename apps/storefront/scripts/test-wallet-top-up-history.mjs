import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
  },
})

const {
  getOptionalTrimmedText,
  getWalletTopUpGatewayKey,
  getWalletTopUpHistoryDateSource,
  normalizeWalletTopUpHistoryStatus,
} = jiti("../src/views/wallet/utils/top-up-history.ts")

test("normalizeWalletTopUpHistoryStatus maps known statuses and treats unknown values safely", () => {
  assert.equal(normalizeWalletTopUpHistoryStatus("succeeded"), "succeeded")
  assert.equal(normalizeWalletTopUpHistoryStatus("cancelled"), "cancelled")
  assert.equal(normalizeWalletTopUpHistoryStatus("failed"), "failed")
  assert.equal(normalizeWalletTopUpHistoryStatus("pending"), "pending")
  assert.equal(normalizeWalletTopUpHistoryStatus("processing"), "processing")

  for (const unknownValue of [
    "canceled",
    "success",
    "unexpected_state",
    "",
    null,
    undefined,
    100,
    {},
  ]) {
    assert.equal(normalizeWalletTopUpHistoryStatus(unknownValue), "unknown")
  }
})

test("getWalletTopUpHistoryDateSource prefers created_at, falls back to processed_at, and returns null when absent", () => {
  assert.equal(
    getWalletTopUpHistoryDateSource({
      created_at: "2026-12-16T10:00:00.000Z",
      processed_at: "2026-12-16T10:05:00.000Z",
    }),
    "2026-12-16T10:00:00.000Z",
  )
  assert.equal(
    getWalletTopUpHistoryDateSource({
      created_at: "   ",
      processed_at: "2026-12-16T10:05:00.000Z",
    }),
    "2026-12-16T10:05:00.000Z",
  )
  assert.equal(
    getWalletTopUpHistoryDateSource({
      created_at: null,
      processed_at: null,
    }),
    null,
  )
})

test("optional gateway and text helpers omit absent or unrecognized values", () => {
  assert.equal(getWalletTopUpGatewayKey("sep"), "sep")
  assert.equal(getWalletTopUpGatewayKey("jibimo"), "jibimo")
  assert.equal(getWalletTopUpGatewayKey("unknown"), null)
  assert.equal(getWalletTopUpGatewayKey(null), null)

  assert.equal(getOptionalTrimmedText("  ref_123  "), "ref_123")
  assert.equal(getOptionalTrimmedText("   "), null)
  assert.equal(getOptionalTrimmedText(null), null)
  assert.equal(getOptionalTrimmedText(undefined), null)
})

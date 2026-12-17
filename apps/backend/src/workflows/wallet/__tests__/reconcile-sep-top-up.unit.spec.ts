import { jibimoClient } from "../../../modules/payment-sep/jibimo-client"
import {
  createLiveWalletSepAdapter,
  matchesWalletTopUpObservation,
} from "../reconcile-sep-top-up"

const liveConfig = {
  apiKey: "unit-test-api-key",
  terminal: "123456",
  returnUrl: "https://shop.example/api/commerce/payment/wallet/sep/callback",
}

const trx = "0009876543210001"
const amount = 150_000

describe("wallet SEP live adapter and observation correlation", () => {
  it.each([
    { status: 1, state_code: 100, terminal_code: "123456" },
    { status: 1, state_code: 100, terminal_code: null },
    { status: 1, state_code: 101, terminal_code: "123456" },
    { status: 0, state_code: 0, terminal_code: "123456" },
    { status: 0, state_code: -3, terminal_code: "123456" },
    { status: 0, state_code: -4, terminal_code: "123456" },
    { status: 0, state_code: -7, terminal_code: "123456" },
    { status: 1, state_code: 102, terminal_code: "123456" },
  ])(
    "parses representative Jibimo response status=$status state=$state_code without assuming live link closure",
    async ({ status, state_code, terminal_code }) => {
      const transport = jest.fn(async () =>
        Response.json({
          tracking_id: trx,
          amount,
          status,
          state_code,
          terminal_code,
        }),
      )
      const adapter = createLiveWalletSepAdapter(jibimoClient(liveConfig, transport))

      const inquired = await adapter.inquire({
        gateway_transaction_id: trx,
      } as Parameters<typeof adapter.inquire>[0])
      expect(inquired).toEqual({
        trx,
        amount,
        status,
        state: state_code,
        terminal: terminal_code,
        bank_tracking_code: null,
      })
      expect(inquired?.original_request_closed).toBeUndefined()

      const verified = await adapter.verify(trx, new Date())
      expect(verified).toEqual({
        trx,
        amount,
        status,
        state: state_code,
        terminal: terminal_code,
        bank_tracking_code: null,
      })
      expect(verified?.original_request_closed).toBeUndefined()
    },
  )

  it.each([100, 101])(
    "maps trace_number preserving leading zeros for Inquiry and Verify on state %i without using rrn or tracking_id",
    async (stateCode) => {
      const transport = jest.fn(async () =>
        Response.json({
          tracking_id: trx,
          rrn: "887766554433",
          trace_number: "00123456",
          amount,
          status: 1,
          state_code: stateCode,
          terminal_code: "123456",
        }),
      )
      const adapter = createLiveWalletSepAdapter(jibimoClient(liveConfig, transport))
      const expected = {
        trx,
        amount,
        status: 1,
        state: stateCode,
        terminal: "123456",
        bank_tracking_code: "00123456",
      }
      await expect(
        adapter.inquire({ gateway_transaction_id: trx } as Parameters<typeof adapter.inquire>[0]),
      ).resolves.toEqual(expected)
      await expect(adapter.verify(trx, new Date())).resolves.toEqual(expected)
    },
  )

  it("returns null from live adapter inquire when no transaction is bound", async () => {
    const transport = jest.fn()
    const adapter = createLiveWalletSepAdapter(jibimoClient(liveConfig, transport))
    await expect(
      adapter.inquire({ gateway_transaction_id: null } as Parameters<typeof adapter.inquire>[0]),
    ).resolves.toBeNull()
    expect(transport).not.toHaveBeenCalled()
  })

  it("correlates transaction, exact integer Rial amount, and applicable terminal", () => {
    const topUp = {
      amount,
      gateway_expected_terminal: "123456",
    }

    expect(
      matchesWalletTopUpObservation(topUp, trx, {
        trx,
        amount,
        terminal: "123456",
      }),
    ).toBe(true)

    // Omitted/nullable terminal remains compatible with the configured attempt.
    expect(
      matchesWalletTopUpObservation(topUp, trx, {
        trx,
        amount,
        terminal: null,
      }),
    ).toBe(true)

    expect(
      matchesWalletTopUpObservation(topUp, trx, {
        trx: "other_trx",
        amount,
        terminal: "123456",
      }),
    ).toBe(false)

    expect(
      matchesWalletTopUpObservation(topUp, trx, {
        trx,
        amount: amount + 1000,
        terminal: "123456",
      }),
    ).toBe(false)

    expect(
      matchesWalletTopUpObservation(topUp, trx, {
        trx,
        amount,
        terminal: "999999",
      }),
    ).toBe(false)
  })
})

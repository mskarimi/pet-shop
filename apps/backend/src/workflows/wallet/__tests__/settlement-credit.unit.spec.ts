/// <reference types="jest" />

import { MedusaError } from "@medusajs/framework/utils"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import { creditSettlementOnce, recoverSettlementCredit, type SettlementCredit } from "../settlement-credit"

function mockStoreCredit(overrides: Partial<Record<keyof IStoreCreditModuleService, jest.Mock>> = {}) {
  return {
    retrieveStoreCreditAccount: jest.fn().mockResolvedValue({
      id: "sc_acc_1",
      customer_id: "cus_1",
      currency_code: "irr",
    }),
    listAccountTransactions: jest.fn().mockResolvedValue([]),
    creditAccounts: jest.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as IStoreCreditModuleService & {
    retrieveStoreCreditAccount: jest.Mock
    listAccountTransactions: jest.Mock
    creditAccounts: jest.Mock
  }
}

const baseInput = (reference: SettlementCredit["reference"] = "order_cancellation"): SettlementCredit => ({
  account_id: "sc_acc_1",
  customer_id: "cus_1",
  currency_code: "irr",
  amount: 50_000,
  reference,
  reference_id: `${reference}:ref_1`,
})

describe("settlement-credit helper", () => {
  it.each([
    ["non-irr currency", { currency_code: "usd" }],
    ["non-integer amount", { amount: 50_000.5 }],
    ["zero amount", { amount: 0 }],
    ["negative amount", { amount: -100 }],
    ["empty reference_id", { reference_id: "" }],
  ])("rejects invalid settlement input (%s)", async (_label, patch) => {
    const storeCredit = mockStoreCredit()
    await expect(
      recoverSettlementCredit(storeCredit, { ...baseInput(), ...patch }),
    ).rejects.toMatchObject({
      type: MedusaError.Types.INVALID_DATA,
      message: "مبلغ یا شناسه واریز معتبر نیست.",
    })
    expect(storeCredit.retrieveStoreCreditAccount).not.toHaveBeenCalled()
  })

  it("throws CONFLICT when wallet owner or currency mismatches", async () => {
    const wrongOwner = mockStoreCredit({
      retrieveStoreCreditAccount: jest.fn().mockResolvedValue({
        id: "sc_acc_1",
        customer_id: "cus_other",
        currency_code: "irr",
      }),
    })
    await expect(recoverSettlementCredit(wrongOwner, baseInput())).rejects.toMatchObject({
      type: MedusaError.Types.CONFLICT,
      message: "وضعیت واریز به کیف پول نیازمند بررسی است.",
    })

    const wrongCurrency = mockStoreCredit({
      retrieveStoreCreditAccount: jest.fn().mockResolvedValue({
        id: "sc_acc_1",
        customer_id: "cus_1",
        currency_code: "usd",
      }),
    })
    await expect(recoverSettlementCredit(wrongCurrency, baseInput())).rejects.toMatchObject({
      type: MedusaError.Types.CONFLICT,
    })
  })

  it.each(["order_cancellation", "sep_unapplied_payment", "wallet_top_up"] as const)(
    "returns existing %s credit idempotently without calling creditAccounts",
    async (reference) => {
      const input = baseInput(reference)
      const existing = {
        id: "sc_trx_existing",
        type: "credit",
        account_id: input.account_id,
        amount: input.amount,
        reference: input.reference,
        reference_id: input.reference_id,
      }
      const storeCredit = mockStoreCredit({
        listAccountTransactions: jest.fn().mockResolvedValue([existing]),
      })

      await expect(creditSettlementOnce(storeCredit, input)).resolves.toBe(existing)
      expect(storeCredit.creditAccounts).not.toHaveBeenCalled()
    },
  )

  it("recovers committed ledger transaction when creditAccounts fails after committing", async () => {
    const input = baseInput("wallet_top_up")
    const committed = {
      id: "sc_trx_committed",
      type: "credit",
      account_id: input.account_id,
      amount: "50000",
      reference: input.reference,
      reference_id: input.reference_id,
    }
    const storeCredit = mockStoreCredit({
      listAccountTransactions: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([committed]),
      creditAccounts: jest.fn().mockRejectedValue(new Error("unique violation / lost response")),
    })

    await expect(creditSettlementOnce(storeCredit, input)).resolves.toBe(committed)
    expect(storeCredit.creditAccounts).toHaveBeenCalledWith([
      {
        account_id: input.account_id,
        amount: input.amount,
        reference: input.reference,
        reference_id: input.reference_id,
      },
    ])
  })

  it("throws CONFLICT when creditAccounts fails and no committed transaction exists", async () => {
    const storeCredit = mockStoreCredit({
      listAccountTransactions: jest.fn().mockResolvedValue([]),
      creditAccounts: jest.fn().mockRejectedValue(new Error("db down")),
    })

    await expect(creditSettlementOnce(storeCredit, baseInput())).rejects.toMatchObject({
      type: MedusaError.Types.CONFLICT,
      message: "وضعیت واریز به کیف پول نیازمند بررسی است.",
    })
  })

  it("throws CONFLICT when stored credit mismatches amount or duplicate credit entries exist", async () => {
    const input = baseInput("order_cancellation")
    const mismatched = mockStoreCredit({
      listAccountTransactions: jest.fn().mockResolvedValue([
        {
          id: "sc_trx_bad",
          type: "credit",
          account_id: input.account_id,
          amount: 49_999,
          reference: input.reference,
          reference_id: input.reference_id,
        },
      ]),
    })
    await expect(recoverSettlementCredit(mismatched, input)).rejects.toMatchObject({
      type: MedusaError.Types.CONFLICT,
    })

    const duplicate = mockStoreCredit({
      listAccountTransactions: jest.fn().mockResolvedValue([
        {
          id: "sc_trx_1",
          type: "credit",
          account_id: input.account_id,
          amount: input.amount,
          reference: input.reference,
          reference_id: input.reference_id,
        },
        {
          id: "sc_trx_2",
          type: "credit",
          account_id: input.account_id,
          amount: input.amount,
          reference: input.reference,
          reference_id: input.reference_id,
        },
      ]),
    })
    await expect(recoverSettlementCredit(duplicate, input)).rejects.toMatchObject({
      type: MedusaError.Types.CONFLICT,
    })
  })
})

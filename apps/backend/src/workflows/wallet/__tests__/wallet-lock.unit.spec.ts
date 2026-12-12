/// <reference types="jest" />

import { Modules } from "@medusajs/framework/utils"
import {
  withCustomerWallet,
  withCustomerWalletTopUpIssuance,
  withWalletTopUpAttempt,
} from "../wallet-lock"

function createContainer() {
  const execute = jest.fn(async (_key: string, fn: () => Promise<unknown>) => fn())
  const resolve = jest.fn((token: string) => {
    if (token === Modules.LOCKING) return { execute }
    throw new Error(`Unexpected token: ${token}`)
  })
  return { container: { resolve } as never, resolve, execute }
}

describe("wallet-lock helpers", () => {
  it("normalizes currency code to lowercase and executes with 30s timeout for withCustomerWallet", async () => {
    const { container, resolve, execute } = createContainer()

    const result = await withCustomerWallet(container, "cus_1", "IRR", async () => "settled")

    expect(result).toBe("settled")
    expect(resolve).toHaveBeenCalledWith(Modules.LOCKING)
    expect(execute).toHaveBeenCalledWith(
      "wallet-settlement:cus_1:irr",
      expect.any(Function),
      { timeout: 30 },
    )
  })

  it("uses exact lock keys and 30s timeout for issuance and attempt locks", async () => {
    const { container, execute } = createContainer()

    await expect(
      withCustomerWalletTopUpIssuance(container, "cus_2", async () => 42),
    ).resolves.toBe(42)
    await expect(
      withWalletTopUpAttempt(container, "wtu_9", async () => "ok"),
    ).resolves.toBe("ok")

    expect(execute).toHaveBeenNthCalledWith(
      1,
      "wallet-top-up-sep-issuance:cus_2",
      expect.any(Function),
      { timeout: 30 },
    )
    expect(execute).toHaveBeenNthCalledWith(
      2,
      "wallet-top-up-attempt:wtu_9",
      expect.any(Function),
      { timeout: 30 },
    )
  })

  it("propagates operation errors without swallowing them", async () => {
    const { container } = createContainer()

    await expect(
      withCustomerWallet(container, "cus_1", "irr", async () => {
        throw new Error("lock body failed")
      }),
    ).rejects.toThrow("lock body failed")
  })
})

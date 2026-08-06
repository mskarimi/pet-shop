declare const afterEach: (callback: () => void) => void
declare const describe: (name: string, callback: () => void) => void
declare const expect: (value: unknown) => { toBe: (expected: unknown) => void }
declare const it: (name: string, callback: () => void) => void

import { isMockPaymentEnabled, paymentProviderMode } from "../config"

const originalEnvironment = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnvironment }
})

describe("payment provider configuration", () => {
  it("disables the mock gateway in production-disabled mode", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    expect(paymentProviderMode()).toBe("disabled")
    expect(isMockPaymentEnabled()).toBe(false)
  })

  it("keeps mock behavior available outside production", () => {
    process.env.NODE_ENV = "test"
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    expect(isMockPaymentEnabled()).toBe(true)
  })
})

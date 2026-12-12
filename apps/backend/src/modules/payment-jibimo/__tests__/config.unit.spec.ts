declare const afterEach: (callback: () => void) => void
declare const describe: (name: string, callback: () => void) => void
declare const expect: (value: unknown) => {
  toBe: (expected: unknown) => void
  toThrow: (message?: string) => void
}
declare const it: (name: string, callback: () => void) => void

import {
  isMockPaymentEnabled,
  isMockWalletTopUpEnabled,
  paymentProviderMode,
  resolveMedusaPaymentProviderMode,
} from "../config"

const originalEnvironment = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnvironment }
})

describe("payment provider configuration", () => {
  it("disables the mock gateway in production-disabled mode", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    expect(paymentProviderMode()).toBe("disabled")
    expect(resolveMedusaPaymentProviderMode()).toBe("disabled")
    expect(isMockPaymentEnabled()).toBe(false)
    expect(isMockWalletTopUpEnabled()).toBe(false)
  })

  it("keeps mock behavior available outside production", () => {
    process.env.NODE_ENV = "test"
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    expect(isMockPaymentEnabled()).toBe(true)
    expect(isMockWalletTopUpEnabled()).toBe(true)
  })

  it("prefers PAYMENT_PROVIDER_MODE over legacy JIBIMO_PROVIDER_MODE and falls back when unset or blank", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.JIBIMO_PROVIDER_MODE = "mock"
    expect(paymentProviderMode()).toBe("disabled")
    expect(isMockPaymentEnabled()).toBe(false)

    process.env.PAYMENT_PROVIDER_MODE = "mock"
    process.env.JIBIMO_PROVIDER_MODE = "disabled"
    expect(paymentProviderMode()).toBe("mock")
    expect(isMockPaymentEnabled()).toBe(true)

    delete process.env.PAYMENT_PROVIDER_MODE
    process.env.JIBIMO_PROVIDER_MODE = "disabled"
    expect(paymentProviderMode()).toBe("disabled")

    process.env.PAYMENT_PROVIDER_MODE = "   "
    process.env.JIBIMO_PROVIDER_MODE = "mock"
    expect(paymentProviderMode()).toBe("mock")

    delete process.env.PAYMENT_PROVIDER_MODE
    delete process.env.JIBIMO_PROVIDER_MODE
    expect(paymentProviderMode()).toBe("mock")
  })

  it("preserves JIBIMO_MOCK_ENABLED as an independent switch and rejects mock in production", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    process.env.JIBIMO_MOCK_ENABLED = "false"
    expect(paymentProviderMode()).toBe("mock")
    expect(isMockPaymentEnabled()).toBe(false)
    expect(isMockWalletTopUpEnabled()).toBe(false)

    process.env.NODE_ENV = "production"
    delete process.env.PAYMENT_PROVIDER_MODE
    process.env.JIBIMO_PROVIDER_MODE = "mock"
    expect(() => resolveMedusaPaymentProviderMode()).toThrow("PAYMENT_PROVIDER_MODE=mock is not allowed in production")
  })
})

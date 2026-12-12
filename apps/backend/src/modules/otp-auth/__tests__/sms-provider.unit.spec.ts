declare const afterEach: (callback: () => void) => void
declare const describe: (name: string, callback: () => void) => void
declare const expect: (value: unknown) => { resolves: { toBeUndefined: () => Promise<void> }; not: { toHaveBeenCalled: () => void; toThrow: () => void; toBe: (expected: unknown) => void }; toBe: (expected: unknown) => void; toThrow: (message: string) => void }
declare const it: (name: string, callback: () => void | Promise<void>) => void

import { createSmsProvider, toKavenegarReceptor } from "../providers/sms-provider"
import { applySepFixtureEnv } from "../../../../integration-tests/sep-app"

const originalEnvironment = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnvironment }
})

describe("SMS provider configuration", () => {
  it("adapts the canonical Backend identity to Kavenegar's domestic receptor format", () => {
    expect(toKavenegarReceptor("+989121234567")).toBe("09121234567")
  })

  it("keeps the credential-free development provider available locally", async () => {
    process.env.SMS_PROVIDER = "dev"
    delete process.env.KAVENEGAR_API_KEY
    delete process.env.KAVENEGAR_OTP_TEMPLATE

    const provider = createSmsProvider({ debugLog: false, nodeEnv: "development" })
    await expect(provider.sendOtp("+989121234567", "482731")).resolves.toBeUndefined()
  })

  it("accepts disabled mode for non-production local validation without sending an OTP", async () => {
    process.env.SMS_PROVIDER = "disabled"
    let infoCalls = 0
    const sendOtp = () => { infoCalls += 1 }
    const provider = createSmsProvider({ logger: { info: sendOtp } as never, debugLog: true, nodeEnv: "test" })

    await expect(provider.sendOtp("09120000000", "123456")).resolves.toBeUndefined()
    expect(infoCalls).toBe(0)
  })

  it("rejects the development provider in production", () => {
    process.env.SMS_PROVIDER = "dev"
    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("SMS_PROVIDER=dev is not allowed in production")
  })

  it("fails closed when the provider is missing or disabled in production", () => {
    delete process.env.SMS_PROVIDER
    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("SMS_PROVIDER=dev")

    process.env.SMS_PROVIDER = "disabled"
    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("SMS_PROVIDER=disabled")
  })

  it("requires Kavenegar configuration only when Kavenegar is selected", () => {
    process.env.SMS_PROVIDER = "kavenegar"
    delete process.env.KAVENEGAR_API_KEY
    delete process.env.KAVENEGAR_OTP_TEMPLATE

    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("KAVENEGAR_API_KEY")
  })

  it("accepts complete Kavenegar production configuration", () => {
    process.env.SMS_PROVIDER = "kavenegar"
    process.env.KAVENEGAR_API_KEY = "test-api-key"
    process.env.KAVENEGAR_OTP_TEMPLATE = "pawslandotp"
    process.env.KAVENEGAR_REQUEST_TIMEOUT_MS = "5000"

    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).not.toThrow()
  })

  it("rejects an empty Kavenegar template", () => {
    process.env.SMS_PROVIDER = "kavenegar"
    process.env.KAVENEGAR_API_KEY = "test-api-key"
    process.env.KAVENEGAR_OTP_TEMPLATE = "  "

    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("KAVENEGAR_OTP_TEMPLATE")
  })

  it("rejects invalid Kavenegar timeout configuration", () => {
    process.env.SMS_PROVIDER = "kavenegar"
    process.env.KAVENEGAR_API_KEY = "test-api-key"
    process.env.KAVENEGAR_OTP_TEMPLATE = "pawslandotp"
    process.env.KAVENEGAR_REQUEST_TIMEOUT_MS = "invalid"

    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("KAVENEGAR_REQUEST_TIMEOUT_MS")
  })

  it("rejects a Kavenegar timeout above Node's timer range", () => {
    process.env.SMS_PROVIDER = "kavenegar"
    process.env.KAVENEGAR_API_KEY = "test-api-key"
    process.env.KAVENEGAR_OTP_TEMPLATE = "pawslandotp"
    process.env.KAVENEGAR_REQUEST_TIMEOUT_MS = "2147483648"

    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("KAVENEGAR_REQUEST_TIMEOUT_MS")
  })

  it("ignores legacy OTP_SMS_PROVIDER and uses SMS_PROVIDER=disabled in isolated SEP fixtures with env restore", async () => {
    process.env.SMS_PROVIDER = "kavenegar"
    process.env.KAVENEGAR_API_KEY = "test-api-key"
    process.env.KAVENEGAR_OTP_TEMPLATE = "pawslandotp"
    process.env.OTP_SMS_PROVIDER = "disabled"
    delete process.env.STOREFRONT_PUBLIC_ORIGIN

    const kavenegarSelected = createSmsProvider({ debugLog: false, nodeEnv: "test" })
    expect(kavenegarSelected.constructor.name).toBe("KavenegarOtpDeliveryProvider")

    const restore = applySepFixtureEnv(
      "postgresql://postgres:postgres@127.0.0.1:5432/sep_integration_local",
      "redis://127.0.0.1:6379/15",
    )
    try {
      expect(process.env.SMS_PROVIDER).toBe("disabled")
      expect(process.env.KAVENEGAR_API_KEY).toBe("")
      expect(process.env.STOREFRONT_PUBLIC_ORIGIN).toBe("http://127.0.0.1:8000")
      const fixtureProvider = createSmsProvider({ debugLog: false, nodeEnv: "test" })
      expect(fixtureProvider.constructor.name).not.toBe("KavenegarOtpDeliveryProvider")
      expect(fixtureProvider.constructor.name).not.toBe("DevSmsProvider")
      await expect(fixtureProvider.sendOtp("09120000000", "123456")).resolves.toBeUndefined()
    } finally {
      restore()
    }

    expect(process.env.SMS_PROVIDER).toBe("kavenegar")
    expect(process.env.KAVENEGAR_API_KEY).toBe("test-api-key")
    expect(process.env.STOREFRONT_PUBLIC_ORIGIN).toBe(undefined)
  })
})

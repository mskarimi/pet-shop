declare const afterEach: (callback: () => void) => void
declare const describe: (name: string, callback: () => void) => void
declare const expect: (value: unknown) => { resolves: { toBeUndefined: () => Promise<void> }; not: { toHaveBeenCalled: () => void }; toBe: (expected: unknown) => void; toThrow: (message: string) => void }
declare const it: (name: string, callback: () => void | Promise<void>) => void

import { createSmsProvider } from "../providers/sms-provider"

const originalEnvironment = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnvironment }
})

describe("SMS provider configuration", () => {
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

  it("requires Kavenegar configuration only when Kavenegar is selected", () => {
    process.env.SMS_PROVIDER = "kavenegar"
    delete process.env.KAVENEGAR_API_KEY
    delete process.env.KAVENEGAR_OTP_TEMPLATE

    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("KAVENEGAR_API_KEY")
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
})

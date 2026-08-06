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
  it("accepts disabled mode without sending an OTP", async () => {
    process.env.SMS_PROVIDER = "disabled"
    let infoCalls = 0
    const sendOtp = () => { infoCalls += 1 }
    const provider = createSmsProvider({ logger: { info: sendOtp } as never, debugLog: true, nodeEnv: "production" })

    await expect(provider.sendOtp("09120000000", "123456")).resolves.toBeUndefined()
    expect(infoCalls).toBe(0)
  })

  it("rejects the development provider in production", () => {
    process.env.SMS_PROVIDER = "dev"
    expect(() => createSmsProvider({ debugLog: false, nodeEnv: "production" })).toThrow("Unsupported SMS_PROVIDER")
  })
})

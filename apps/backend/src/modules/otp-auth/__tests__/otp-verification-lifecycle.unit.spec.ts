/// <reference types="jest" />

import OtpAuthService from "../service"
import { OtpAuthError } from "../errors"

type TestService = Record<string, jest.Mock> & {
  locking: { execute: jest.Mock }
}

const activeChallenge = {
  id: "otpch_1",
  phone: "+989121234567",
  code_hash: "hash",
  expires_at: new Date(Date.now() + 60_000),
  attempts: 0,
  max_attempts: 5,
  consumed_at: null,
}

const createService = (): TestService => {
  const service = Object.create(OtpAuthService.prototype) as TestService
  service.locking = { execute: jest.fn(async (_key: string, job: () => Promise<unknown>) => await job()) }
  service.normalizePhone = jest.fn((phone: string) => phone)
  service.cleanMetadata = jest.fn((value: string | undefined) => value ?? null)
  service.recordAndEnforceVerifyRateLimit = jest.fn().mockResolvedValue(undefined)
  service.findLatestChallenge = jest.fn().mockResolvedValue(activeChallenge)
  service.compareOtp = jest.fn(() => true)
  service.consumeOtpChallenge = jest.fn().mockResolvedValue(true)
  service.updateOtpChallenges = jest.fn().mockResolvedValue(undefined)
  service.findOrCreateCustomer = jest.fn().mockResolvedValue({
    id: "cus_1",
    phone: activeChallenge.phone,
    email: null,
    has_account: true,
    metadata: null,
  })
  service.findOrCreateAuthIdentity = jest.fn().mockResolvedValue({ id: "auth_1" })
  service.createCustomerJwt = jest.fn(() => "customer-jwt")
  return service
}

describe("OTP verification lifecycle", () => {
  it("accepts a correct unexpired code once and returns the existing authentication response", async () => {
    const service = createService()

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "482731" })).resolves.toEqual({
      token: "customer-jwt",
      customer: {
        id: "cus_1",
        phone: activeChallenge.phone,
        email: null,
        has_account: true,
        metadata: null,
      },
    })
    expect(service.locking.execute).toHaveBeenCalledWith("otp-auth:verify:+989121234567", expect.any(Function))
    expect(service.consumeOtpChallenge).toHaveBeenCalledWith(activeChallenge)
  })

  it("rejects an incorrect code and records a failed attempt", async () => {
    const service = createService()
    service.compareOtp.mockReturnValue(false)

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "000000" }))
      .rejects.toMatchObject({ code: "OTP_INVALID" } satisfies Partial<OtpAuthError>)

    expect(service.updateOtpChallenges).toHaveBeenCalledWith({ id: "otpch_1", attempts: 1 })
    expect(service.consumeOtpChallenge).not.toHaveBeenCalled()
  })

  it("consumes the challenge on its final failed attempt", async () => {
    const service = createService()
    service.findLatestChallenge.mockResolvedValue({ ...activeChallenge, attempts: 4, max_attempts: 5 })
    service.compareOtp.mockReturnValue(false)

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "000000" }))
      .rejects.toMatchObject({ code: "OTP_INVALID" } satisfies Partial<OtpAuthError>)

    expect(service.updateOtpChallenges).toHaveBeenCalledWith(expect.objectContaining({
      id: "otpch_1",
      attempts: 5,
      consumed_at: expect.any(Date),
    }))
  })

  it("stops a rate-limited verification before reading a challenge", async () => {
    const service = createService()
    const rateLimitError = new OtpAuthError("OTP_TOO_MANY_ATTEMPTS")
    service.recordAndEnforceVerifyRateLimit.mockRejectedValue(rateLimitError)

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "482731" })).rejects.toBe(rateLimitError)

    expect(service.findLatestChallenge).not.toHaveBeenCalled()
  })

  it("rejects an expired challenge before authenticating", async () => {
    const service = createService()
    service.findLatestChallenge.mockResolvedValue({ ...activeChallenge, expires_at: new Date(Date.now() - 1) })

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "482731" }))
      .rejects.toMatchObject({ code: "OTP_EXPIRED" } satisfies Partial<OtpAuthError>)

    expect(service.findOrCreateCustomer).not.toHaveBeenCalled()
  })

  it("rejects a consumed challenge before authenticating", async () => {
    const service = createService()
    service.findLatestChallenge.mockResolvedValue({ ...activeChallenge, consumed_at: new Date() })

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "482731" }))
      .rejects.toMatchObject({ code: "OTP_CONSUMED" } satisfies Partial<OtpAuthError>)

    expect(service.findOrCreateCustomer).not.toHaveBeenCalled()
  })

  it("rejects a code when another verifier has already claimed it", async () => {
    const service = createService()
    service.consumeOtpChallenge.mockResolvedValue(false)

    await expect(service.verifyOtp({ phone: activeChallenge.phone, otp: "482731" }))
      .rejects.toMatchObject({ code: "OTP_CONSUMED" } satisfies Partial<OtpAuthError>)

    expect(service.findOrCreateCustomer).not.toHaveBeenCalled()
  })
})

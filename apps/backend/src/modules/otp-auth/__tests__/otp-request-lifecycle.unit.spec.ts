/// <reference types="jest" />

import OtpAuthService from "../service"
import { OtpAuthError } from "../errors"

type TestService = Record<string, jest.Mock> & {
  locking: { execute: jest.Mock }
}

const createService = (): TestService => {
  const service = Object.create(OtpAuthService.prototype) as TestService
  service.config = { smsDisabled: false } as never
  service.locking = { execute: jest.fn(async (_key: string, job: () => Promise<void>) => await job()) }
  service.normalizePhone = jest.fn((phone: string) => phone)
  service.cleanMetadata = jest.fn((value: string | undefined) => value ?? null)
  service.enforceRequestRateLimit = jest.fn().mockResolvedValue(undefined)
  service.expireOtpChallenges = jest.fn().mockResolvedValue(undefined)
  service.consumePriorOtpChallenges = jest.fn().mockResolvedValue(undefined)
  service.generateOtp = jest.fn(() => "482731")
  service.hashOtp = jest.fn(() => "hash")
  service.createOtpChallenge = jest.fn().mockResolvedValue({ id: "otpch_1" })
  service.sendOtp = jest.fn().mockResolvedValue(undefined)
  service.updateOtpChallenges = jest.fn().mockResolvedValue(undefined)
  return service
}

describe("OTP request lifecycle", () => {
  it("stops a rate-limited request before replacing a challenge or sending an SMS", async () => {
    const service = createService()
    const rateLimitError = new OtpAuthError("OTP_TOO_MANY_REQUESTS")
    service.enforceRequestRateLimit.mockRejectedValue(rateLimitError)

    await expect(service.requestOtp({ phone: "+989121234567" })).rejects.toBe(rateLimitError)

    expect(service.consumePriorOtpChallenges).not.toHaveBeenCalled()
    expect(service.createOtpChallenge).not.toHaveBeenCalled()
    expect(service.sendOtp).not.toHaveBeenCalled()
  })

  it("serializes a resend and consumes the old challenge only after replacement delivery succeeds", async () => {
    const service = createService()

    await service.requestOtp({ phone: "+989121234567" })

    expect(service.locking.execute).toHaveBeenCalledWith("otp-auth:request:+989121234567", expect.any(Function))
    expect(service.consumePriorOtpChallenges).toHaveBeenCalledWith("+989121234567", "otpch_1")
    expect(service.sendOtp.mock.invocationCallOrder[0]).toBeLessThan(service.consumePriorOtpChallenges.mock.invocationCallOrder[0])
  })

  it("consumes only the undelivered replacement when delivery fails, preserving the prior delivered OTP", async () => {
    const service = createService()
    const deliveryError = new OtpAuthError("OTP_SMS_DELIVERY_FAILED")
    service.sendOtp.mockRejectedValue(deliveryError)

    await expect(service.requestOtp({ phone: "+989121234567" })).rejects.toBe(deliveryError)

    expect(service.updateOtpChallenges).toHaveBeenCalledWith(expect.objectContaining({
      id: "otpch_1",
      consumed_at: expect.any(Date),
    }))
    expect(service.createOtpChallenge).toHaveBeenCalledTimes(1)
    expect(service.consumePriorOtpChallenges).not.toHaveBeenCalled()
  })

  it("maps the database one-active-challenge conflict to the existing cooldown response", async () => {
    const service = createService()
    service.createOtpChallenge.mockRejectedValue(Object.assign(new Error("duplicate"), { code: "23505" }))

    await expect(service.requestOtp({ phone: "+989121234567" }))
      .rejects.toMatchObject({ code: "OTP_REQUEST_COOLDOWN" })

    expect(service.sendOtp).not.toHaveBeenCalled()
  })
})

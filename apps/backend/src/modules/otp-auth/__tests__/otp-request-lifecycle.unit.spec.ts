/// <reference types="jest" />

import OtpAuthService from "../service"
import { OtpAuthError } from "../errors"

type TestService = Record<string, jest.Mock>

const createService = (): TestService => {
  const service = Object.create(OtpAuthService.prototype) as TestService
  service.config = { smsDisabled: false } as never
  service.normalizePhone = jest.fn((phone: string) => phone)
  service.cleanMetadata = jest.fn((value: string | undefined) => value ?? null)
  service.enforceRequestRateLimit = jest.fn().mockResolvedValue(undefined)
  service.expireOtpChallenges = jest.fn().mockResolvedValue(undefined)
  service.generateOtp = jest.fn(() => "482731")
  service.hashOtp = jest.fn(() => "hash")
  service.createOtpChallenge = jest.fn().mockResolvedValue({ id: "otpch_1" })
  service.sendOtp = jest.fn().mockResolvedValue(undefined)
  service.updateOtpChallenges = jest.fn().mockResolvedValue(undefined)
  return service
}

describe("OTP request lifecycle", () => {
  it("consumes the persisted challenge when delivery fails, preserving cooldown accounting and never reporting success", async () => {
    const service = createService()
    const deliveryError = new OtpAuthError("OTP_SMS_DELIVERY_FAILED")
    service.sendOtp.mockRejectedValue(deliveryError)

    await expect(service.requestOtp({ phone: "+989121234567" })).rejects.toBe(deliveryError)

    expect(service.updateOtpChallenges).toHaveBeenCalledWith(expect.objectContaining({
      id: "otpch_1",
      consumed_at: expect.any(Date),
    }))
    expect(service.createOtpChallenge).toHaveBeenCalledTimes(1)
  })

  it("preserves the controlled delivery error if failure compensation also fails", async () => {
    const service = createService()
    const deliveryError = new OtpAuthError("OTP_SMS_DELIVERY_FAILED")
    service.sendOtp.mockRejectedValue(deliveryError)
    service.updateOtpChallenges.mockRejectedValue(new Error("database unavailable"))

    await expect(service.requestOtp({ phone: "+989121234567" })).rejects.toBe(deliveryError)
  })

  it("maps the database one-active-challenge conflict to the existing cooldown response", async () => {
    const service = createService()
    service.createOtpChallenge.mockRejectedValue(Object.assign(new Error("duplicate"), { code: "23505" }))

    await expect(service.requestOtp({ phone: "+989121234567" }))
      .rejects.toMatchObject({ code: "OTP_REQUEST_COOLDOWN" })

    expect(service.sendOtp).not.toHaveBeenCalled()
  })
})

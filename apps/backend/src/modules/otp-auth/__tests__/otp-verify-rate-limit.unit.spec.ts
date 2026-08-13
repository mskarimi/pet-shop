/// <reference types="jest" />

import OtpAuthService from "../service"
import { OtpAuthError } from "../errors"

describe("OTP verification IP rate limiting", () => {
  it("records each verification attempt and blocks only attempts beyond the configured window limit", async () => {
    const service = Object.create(OtpAuthService.prototype) as Record<string, jest.Mock> & {
      config: { verifyWindowSeconds: number; maxVerifyAttemptsPerIp: number }
    }
    service.config = { verifyWindowSeconds: 3600, maxVerifyAttemptsPerIp: 2 }
    service.createOtpVerificationAttempts = jest.fn().mockResolvedValue(undefined)
    service.listAndCountOtpVerificationAttempts = jest.fn()
      .mockResolvedValueOnce([[], 2])
      .mockResolvedValueOnce([[], 3])

    await expect(service.recordAndEnforceVerifyRateLimit("203.0.113.4")).resolves.toBeUndefined()
    await expect(service.recordAndEnforceVerifyRateLimit("203.0.113.4"))
      .rejects.toMatchObject({ code: "OTP_TOO_MANY_ATTEMPTS" } satisfies Partial<OtpAuthError>)

    expect(service.createOtpVerificationAttempts).toHaveBeenCalledTimes(2)
    expect(service.createOtpVerificationAttempts).toHaveBeenCalledWith({ ip_address: "203.0.113.4" })
  })
})

/// <reference types="jest" />

import OtpAuthService from "../service"
import { OtpAuthError } from "../errors"

describe("OTP verification IP rate limiting", () => {
  it("records each verification attempt and blocks only attempts beyond the configured window limit", async () => {
    const service = Object.create(OtpAuthService.prototype) as Record<string, jest.Mock> & {
      config: { verifyWindowSeconds: number; maxVerifyAttemptsPerIp: number }
      otpChallengeRepository: { getActiveManager: jest.Mock }
    }
    service.config = { verifyWindowSeconds: 3600, maxVerifyAttemptsPerIp: 2 }
    const execute = jest.fn()
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ count: 2 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ count: 3 }])
    service.otpChallengeRepository = {
      getActiveManager: jest.fn().mockReturnValue({ getConnection: () => ({ execute }) }),
    }

    await expect(service.recordAndEnforceVerifyRateLimit("203.0.113.4")).resolves.toBeUndefined()
    await expect(service.recordAndEnforceVerifyRateLimit("203.0.113.4"))
      .rejects.toMatchObject({ code: "OTP_TOO_MANY_ATTEMPTS" } satisfies Partial<OtpAuthError>)

    expect(execute).toHaveBeenCalledTimes(4)
    expect(execute.mock.calls[0][0]).toContain("insert into otp_verification_attempt")
    expect(execute.mock.calls[0][1][1]).toBe("203.0.113.4")
  })
})

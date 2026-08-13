/// <reference types="jest" />

import OtpAuthService, { claimOtpChallenge } from "../service"

describe("OTP challenge consumption", () => {
  it("uses a single conditional database update and accepts exactly one claimant", async () => {
    let consumed = false
    const nativeUpdate = jest.fn(async (_entity: unknown, where: { id: string; consumed_at: null; expires_at: { $gt: Date }; attempts: { $lt: number } }) => {
      if (where.id !== "otpch_1" || consumed) return 0
      consumed = true
      return 1
    })
    const repository = {
      entity: "OtpChallenge",
      getActiveManager: () => ({ nativeUpdate }),
    }

    const [first, second] = await Promise.all([
      claimOtpChallenge(repository, "otpch_1", 5),
      claimOtpChallenge(repository, "otpch_1", 5),
    ])

    expect([first, second].filter(Boolean)).toHaveLength(1)
    expect(nativeUpdate).toHaveBeenCalledTimes(2)
    expect(nativeUpdate).toHaveBeenCalledWith("OtpChallenge", expect.objectContaining({
      id: "otpch_1",
      consumed_at: null,
      expires_at: expect.objectContaining({ $gt: expect.any(Date) }),
      attempts: { $lt: 5 },
    }), expect.objectContaining({ consumed_at: expect.any(Date) }))
  })

  it("claims a valid challenge relative to the current time, not its own expiry", async () => {
    const nativeUpdate = jest.fn().mockResolvedValue(1)
    const repository = {
      entity: "OtpChallenge",
      getActiveManager: () => ({ nativeUpdate }),
    }
    const now = new Date("2026-08-13T00:00:00.000Z")
    const expiresAt = new Date("2026-08-13T00:05:00.000Z")

    await claimOtpChallenge(repository, "otpch_1", 5, now, now)

    const where = nativeUpdate.mock.calls[0][1]
    expect(where.expires_at.$gt).toBe(now)
    expect(where.expires_at.$gt.getTime()).toBeLessThan(expiresAt.getTime())
  })

  it("uses a conditional SQL update for the runtime one-time consumption path", async () => {
    const execute = jest.fn().mockResolvedValue([{ id: "otpch_1" }])
    const service = Object.create(OtpAuthService.prototype) as Record<string, unknown> & {
      consumeOtpChallenge: (challenge: { id: string; max_attempts: number }) => Promise<boolean>
    }
    service.otpChallengeRepository = {
      getActiveManager: () => ({ getConnection: () => ({ execute }) }),
    }

    await expect(service.consumeOtpChallenge({ id: "otpch_1", max_attempts: 5 })).resolves.toBe(true)

    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining("consumed_at is null"),
      ["otpch_1", 5]
    )
  })
})

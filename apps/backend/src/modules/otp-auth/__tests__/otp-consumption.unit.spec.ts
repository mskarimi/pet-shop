/// <reference types="jest" />

import { claimOtpChallenge } from "../service"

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
      claimOtpChallenge(repository, "otpch_1", new Date(Date.now() + 60_000), 5),
      claimOtpChallenge(repository, "otpch_1", new Date(Date.now() + 60_000), 5),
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
})

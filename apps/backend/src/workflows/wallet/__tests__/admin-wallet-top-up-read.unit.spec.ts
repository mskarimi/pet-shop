import {
  ADMIN_WALLET_TOP_UP_DEFAULT_LIMIT,
  ADMIN_WALLET_TOP_UP_MAX_LIMIT,
  adminWalletTopUpListQuery,
} from "../admin-wallet-top-up-read"

describe("admin wallet top-up list query validation", () => {
  it("applies bounded defaults when optional parameters are omitted", () => {
    expect(adminWalletTopUpListQuery.parse({})).toEqual({
      limit: ADMIN_WALLET_TOP_UP_DEFAULT_LIMIT,
      offset: 0,
    })
  })

  it("accepts valid exact identifier, status, limit, and offset", () => {
    expect(
      adminWalletTopUpListQuery.parse({
        q: "  wtu_123  ",
        status: "succeeded",
        limit: String(ADMIN_WALLET_TOP_UP_MAX_LIMIT),
        offset: "25",
      }),
    ).toEqual({
      q: "wtu_123",
      status: "succeeded",
      limit: ADMIN_WALLET_TOP_UP_MAX_LIMIT,
      offset: 25,
    })
  })

  it.each([
    { q: "" },
    { q: "   " },
    { q: "x".repeat(129) },
    { status: "unknown" },
    { limit: "" },
    { limit: "0" },
    { limit: "-1" },
    { limit: "51" },
    { limit: "1.5" },
    { limit: "abc" },
    { offset: "" },
    { offset: "-1" },
    { offset: "1.5" },
    { offset: "abc" },
    { unknown: "1" },
  ])("rejects invalid query input %p", (input) => {
    expect(adminWalletTopUpListQuery.safeParse(input).success).toBe(false)
  })
})

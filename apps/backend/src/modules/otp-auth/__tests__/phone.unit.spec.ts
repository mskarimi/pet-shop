import { normalizeIranianMobilePhone } from "../phone"

describe("normalizeIranianMobilePhone", () => {
  it.each([
    ["09121234567", "+989121234567"],
    ["9121234567", "+989121234567"],
    ["+989121234567", "+989121234567"],
    ["989121234567", "+989121234567"],
    ["00989121234567", "+989121234567"],
    ["۰۹۱۲۱۲۳۴۵۶۷", "+989121234567"],
    ["٠٩١٢١٢٣٤٥٦٧", "+989121234567"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeIranianMobilePhone(input)).toBe(expected)
  })

  it("rejects non-Iranian mobile numbers", () => {
    expect(() => normalizeIranianMobilePhone("02112345678")).toThrow("شماره موبایل وارد شده معتبر نیست.")
  })
})

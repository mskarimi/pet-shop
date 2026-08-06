declare const describe: (name: string, callback: () => void) => void
declare const expect: (value: unknown) => { toBe: (expected: unknown) => void; toThrow: (message: string) => void }
declare const it: {
  (name: string, callback: () => void): void
  each: (cases: Array<[string, string]>) => (name: string, callback: (input: string, expected: string) => void) => void
}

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
  ])("normalizes %s", (input: string, expected: string) => {
    expect(normalizeIranianMobilePhone(input)).toBe(expected)
  })

  it("rejects non-Iranian mobile numbers", () => {
    expect(() => normalizeIranianMobilePhone("02112345678")).toThrow("شماره موبایل وارد شده معتبر نیست.")
  })
})

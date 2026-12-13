import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
    "@queries": fileURLToPath(new URL("../src/queries", import.meta.url)),
    "@views": fileURLToPath(new URL("../src/views", import.meta.url)),
  },
})

const { ApiError } = jiti("../src/lib/api/errors.ts")
const {
  DEFAULT_POST_LOGIN_REDIRECT,
  PRIVATE_NO_STORE_HEADERS,
  resolveOtpVerifySession,
} = jiti("../src/app/api/app/auth/otp/verify/handler.ts")
const { getSafeCallbackUrl, resolvePostLoginRedirect } = jiti(
  "../src/views/account/utils/redirect.ts",
)

test("resolveOtpVerifySession sets session cookie, transfers cart, returns /account/profile, and omits token", async () => {
  const calls = []

  const result = await resolveOtpVerifySession({
    body: { phone: "09123456789", otp: "123456" },
    verifyOtp: async (input) => {
      calls.push(["verifyOtp", input.phone])
      return {
        token: "jwt_secret_value",
        customer: {
          id: "cus_01",
          phone: "09123456789",
          has_account: true,
        },
      }
    },
    setAuthToken: async (token) => {
      calls.push(["setAuthToken", token === "jwt_secret_value"])
    },
    transferCart: async () => {
      calls.push(["transferCart"])
    },
  })

  assert.equal(result.status, 200)
  assert.deepEqual(result.headers, PRIVATE_NO_STORE_HEADERS)
  assert.deepEqual(result.body, {
    customer: {
      id: "cus_01",
      phone: "09123456789",
      has_account: true,
    },
    redirectTo: DEFAULT_POST_LOGIN_REDIRECT,
  })
  assert.equal(JSON.stringify(result.body).includes("jwt_secret_value"), false)
  assert.deepEqual(calls, [
    ["verifyOtp", "09123456789"],
    ["setAuthToken", true],
    ["transferCart"],
  ])
})

test("resolveOtpVerifySession preserves authentication when guest cart transfer fails", async () => {
  const result = await resolveOtpVerifySession({
    body: { phone: "09123456789", otp: "123456" },
    verifyOtp: async () => ({
      token: "jwt_secret_value",
      customer: { id: "cus_01", phone: "09123456789" },
    }),
    setAuthToken: async () => undefined,
    transferCart: async () => {
      throw new Error("cart transfer failed")
    },
  })

  assert.equal(result.status, 200)
  assert.deepEqual(result.headers, PRIVATE_NO_STORE_HEADERS)
  assert.equal(result.body.redirectTo, "/account/profile")
})

test("resolveOtpVerifySession rejects missing fields without calling backend or setting cookie", async () => {
  let verifyCalls = 0
  let cookieCalls = 0

  for (const [body, expectedCode] of [
    [null, "OTP_PHONE_REQUIRED"],
    [{}, "OTP_PHONE_REQUIRED"],
    [{ phone: "  ", otp: "123456" }, "OTP_PHONE_REQUIRED"],
    [{ phone: "09123456789", otp: "" }, "OTP_CODE_REQUIRED"],
    [{ phone: "09123456789" }, "OTP_CODE_REQUIRED"],
  ]) {
    const result = await resolveOtpVerifySession({
      body,
      verifyOtp: async () => {
        verifyCalls += 1
        return { token: "tok", customer: { id: "cus_01" } }
      },
      setAuthToken: async () => {
        cookieCalls += 1
      },
      transferCart: async () => undefined,
    })

    assert.equal(result.status, 400)
    assert.deepEqual(result.headers, PRIVATE_NO_STORE_HEADERS)
    assert.deepEqual(result.body, {
      success: false,
      code: expectedCode,
      message: "",
    })
  }

  assert.equal(verifyCalls, 0)
  assert.equal(cookieCalls, 0)
})

test("resolveOtpVerifySession preserves backend OTP error codes/statuses and never establishes session", async () => {
  for (const [status, code] of [
    [400, "OTP_INVALID"],
    [400, "OTP_EXPIRED"],
    [400, "OTP_CONSUMED"],
    [429, "OTP_TOO_MANY_ATTEMPTS"],
    [502, "OTP_SMS_DELIVERY_FAILED"],
    [503, "OTP_SMS_PROVIDER_UNAVAILABLE"],
  ]) {
    let cookieCalls = 0
    let transferCalls = 0

    const result = await resolveOtpVerifySession({
      body: { phone: "09123456789", otp: "000000" },
      verifyOtp: async () => {
        throw new ApiError("backend error", { status, code })
      },
      setAuthToken: async () => {
        cookieCalls += 1
      },
      transferCart: async () => {
        transferCalls += 1
      },
    })

    assert.equal(result.status, status)
    assert.deepEqual(result.headers, PRIVATE_NO_STORE_HEADERS)
    assert.deepEqual(result.body, {
      success: false,
      code,
      message: "",
    })
    assert.equal(cookieCalls, 0)
    assert.equal(transferCalls, 0)
  }
})

test("resolveOtpVerifySession returns 500 when token/customer is incomplete or cookie write fails", async () => {
  let transferCalls = 0

  const incompleteToken = await resolveOtpVerifySession({
    body: { phone: "09123456789", otp: "123456" },
    verifyOtp: async () => ({ token: "", customer: { id: "cus_01" } }),
    setAuthToken: async () => {
      throw new Error("should not be called")
    },
    transferCart: async () => {
      transferCalls += 1
    },
  })
  assert.equal(incompleteToken.status, 500)
  assert.equal(incompleteToken.body.code, "UNKNOWN_OTP_ERROR")
  assert.deepEqual(incompleteToken.headers, PRIVATE_NO_STORE_HEADERS)

  const incompleteCustomer = await resolveOtpVerifySession({
    body: { phone: "09123456789", otp: "123456" },
    verifyOtp: async () => ({ token: "jwt_tok", customer: { id: "" } }),
    setAuthToken: async () => {
      throw new Error("should not be called")
    },
    transferCart: async () => {
      transferCalls += 1
    },
  })
  assert.equal(incompleteCustomer.status, 500)
  assert.equal(incompleteCustomer.body.code, "UNKNOWN_OTP_ERROR")

  const cookieFailure = await resolveOtpVerifySession({
    body: { phone: "09123456789", otp: "123456" },
    verifyOtp: async () => ({
      token: "jwt_tok",
      customer: { id: "cus_01" },
    }),
    setAuthToken: async () => {
      throw new Error("cookie jar unavailable")
    },
    transferCart: async () => {
      transferCalls += 1
    },
  })
  assert.equal(cookieFailure.status, 500)
  assert.equal(cookieFailure.body.code, "UNKNOWN_OTP_ERROR")
  assert.deepEqual(cookieFailure.headers, PRIVATE_NO_STORE_HEADERS)
  assert.equal(transferCalls, 0)
})

test("resolvePostLoginRedirect and getSafeCallbackUrl sanitize callback URLs and default to /account/profile", () => {
  assert.equal(getSafeCallbackUrl(null), null)
  assert.equal(getSafeCallbackUrl(""), null)
  assert.equal(getSafeCallbackUrl("https://evil.example/account"), null)
  assert.equal(getSafeCallbackUrl("//evil.example/account"), null)
  assert.equal(getSafeCallbackUrl("/account\\evil"), null)
  assert.equal(getSafeCallbackUrl("/account\n/evil"), null)
  assert.equal(getSafeCallbackUrl("/account\t/evil"), null)
  assert.equal(getSafeCallbackUrl("/account/addresses"), "/account/addresses")

  assert.equal(resolvePostLoginRedirect(null), "/account/profile")
  assert.equal(
    resolvePostLoginRedirect("https://evil.example"),
    "/account/profile",
  )
  assert.equal(
    resolvePostLoginRedirect("/account/addresses", "/account/profile"),
    "/account/addresses",
  )
  assert.equal(
    resolvePostLoginRedirect("/account/checkout", "/account/profile"),
    "/account/checkout",
  )
  assert.equal(
    resolvePostLoginRedirect("/cart", "/account/profile"),
    "/cart",
  )
  assert.equal(
    resolvePostLoginRedirect("/payment-result?id=123", "/account/profile"),
    "/payment-result?id=123",
  )
})

test("OTP routing and Server Action contracts hold", () => {
  const verifyRouteSource = readFileSync(
    new URL("../src/app/api/app/auth/otp/verify/route.ts", import.meta.url),
    "utf8",
  )
  assert.match(verifyRouteSource, /export const dynamic = "force-dynamic"/)
  assert.match(verifyRouteSource, /resolveOtpVerifySession/)

  const accountServicesSource = readFileSync(
    new URL("../src/views/account/services/index.ts", import.meta.url),
    "utf8",
  )
  assert.doesNotMatch(accountServicesSource, /verifyAccountOtp/)
  assert.match(accountServicesSource, /requestAccountOtp/)

  const dashboardIndexSource = readFileSync(
    new URL(
      "../src/app/(main)/account/@dashboard/page.tsx",
      import.meta.url,
    ),
    "utf8",
  )
  assert.match(dashboardIndexSource, /redirect\("\/account\/profile"\)/)
})

// Run from the workspace root or storefront with PLAYWRIGHT_MODULE pointing to a local Playwright installation.
import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer, request as httpRequest } from "node:http"
import { createRequire } from "node:module"
import { after, before, describe, test } from "node:test"
import { startFixtureStorefront } from "./browser-fixture-storefront.mjs"

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const CUSTOMER_A = {
  id: "cus_sep_a",
  first_name: "سارا",
  last_name: "محمدی",
  phone: "09121111111",
  email: "sara@example.test",
  addresses: [],
  orders: [],
}

const CUSTOMER_B = {
  id: "cus_sep_b",
  first_name: "علی",
  last_name: "رضایی",
  phone: "09122222222",
  email: "ali@example.test",
  addresses: [],
  orders: [],
}

const TOKEN_A = "jwt_sep_customer_a"
const TOKEN_B = "jwt_sep_customer_b"
const EXPIRED_TOKEN = "jwt_sep_expired"

function createGate() {
  let release
  const promise = new Promise((resolve) => {
    release = resolve
  })
  return { promise, release }
}

async function listenLocal(server, host) {
  if (host) {
    server.listen(0, host)
  } else {
    server.listen(0)
  }
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("Expected numeric server port")
  }
  return address.port
}

function parseCookies(cookieHeader) {
  const cookies = {}
  if (!cookieHeader) return cookies
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=")
    if (idx <= 0) continue
    const name = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    cookies[name] = decodeURIComponent(value)
  }
  return cookies
}

async function readJsonBody(req) {
  let raw = ""
  for await (const chunk of req) {
    raw += chunk
  }
  return raw ? JSON.parse(raw) : {}
}

describe("SEP cross-site return session recovery (Chrome)", () => {
  let storefront
  let backendServer
  let proxyServer
  let gatewayServer
  let browser
  let storefrontOrigin
  let gatewayOrigin
  let backendOrigin

  const requestLogs = []

  const state = {
    revokedTokens: new Set(),
    bridgeGate: null,
    bridgeGateStarted: null,
    customerMeGate: null,
    customerMeGateStarted: null,
    paymentResultGate: null,
    paymentResultGateStarted: null,
    walletTopUpGate: null,
    walletTopUpGateStarted: null,
    nextCustomerMeErrorStatus: null,
    delayNextCustomerMe: false,
    customerMeCalls: 0,
    paymentResultCalls: [],
    walletTopUpCalls: [],
    checkoutCallbackHits: 0,
    walletCallbackHits: 0,
    mutations: {
      paymentInitiations: 0,
      paymentSettlements: 0,
      walletCredits: 0,
    },
    checkoutResults: new Map(),
    walletTopUps: new Map(),
  }

  function resetScenarioState() {
    requestLogs.length = 0
    state.revokedTokens.clear()
    state.bridgeGate = null
    state.bridgeGateStarted = null
    state.customerMeGate = null
    state.customerMeGateStarted = null
    state.paymentResultGate = null
    state.paymentResultGateStarted = null
    state.walletTopUpGate = null
    state.walletTopUpGateStarted = null
    state.nextCustomerMeErrorStatus = null
    state.delayNextCustomerMe = false
    state.customerMeCalls = 0
    state.paymentResultCalls.length = 0
    state.walletTopUpCalls.length = 0
    state.checkoutCallbackHits = 0
    state.walletCallbackHits = 0
    state.mutations.paymentInitiations = 0
    state.mutations.paymentSettlements = 0
    state.mutations.walletCredits = 0
    state.checkoutResults.clear()
    state.walletTopUps.clear()

    state.checkoutResults.set("ckad_success_a", {
      customerId: CUSTOMER_A.id,
      payload: {
        success: true,
        status: "success",
        message: "سفارش شما با موفقیت ثبت شد.",
        tracking_id: "STRK-1001",
        bank_tracking_id: "000991122",
        payment_review_required: false,
        payment: {
          provider: "sep",
          amount: 250_000,
          currency_code: "irr",
          reference_id: "REF-1001",
          tracking_id: "STRK-1001",
          order_id: "order_sep_a_1",
          cart_id: "cart_sep_a_1",
        },
      },
    })

    state.checkoutResults.set("ckad_owned_b", {
      customerId: CUSTOMER_B.id,
      payload: {
        success: true,
        status: "success",
        message: "سفارش مشتری دیگر",
        tracking_id: "STRK-SECRET-B",
        bank_tracking_id: "999888777",
        payment: {
          provider: "sep",
          amount: 990_000,
          currency_code: "irr",
          reference_id: "REF-SECRET-B",
          tracking_id: "STRK-SECRET-B",
          order_id: "order_secret_b",
          cart_id: "cart_secret_b",
        },
      },
    })

    state.walletTopUps.set("wtu_success_a", {
      customerId: CUSTOMER_A.id,
      top_up: {
        id: "wtu_success_a",
        customer_id: CUSTOMER_A.id,
        amount: 150_000,
        currency_code: "irr",
        gateway: "sep",
        status: "succeeded",
        payment_reference: "WTU-REF-1001",
        gateway_transaction_id: "trx_wallet_ok",
        bank_tracking_code: "000445566",
        store_credit_transaction_id: "sc_tx_1001",
      },
    })

    state.walletTopUps.set("wtu_cancelled_a", {
      customerId: CUSTOMER_A.id,
      top_up: {
        id: "wtu_cancelled_a",
        customer_id: CUSTOMER_A.id,
        amount: 150_000,
        currency_code: "irr",
        gateway: "sep",
        status: "cancelled",
        payment_reference: "WTU-REF-CANCEL",
        gateway_transaction_id: "trx_wallet_cancel",
        bank_tracking_code: null,
        store_credit_transaction_id: null,
      },
    })

    state.walletTopUps.set("wtu_owned_b", {
      customerId: CUSTOMER_B.id,
      top_up: {
        id: "wtu_owned_b",
        customer_id: CUSTOMER_B.id,
        amount: 880_000,
        currency_code: "irr",
        gateway: "sep",
        status: "succeeded",
        payment_reference: "WTU-SECRET-B",
        gateway_transaction_id: "trx_wallet_b",
        bank_tracking_code: "777666555",
        store_credit_transaction_id: "sc_tx_secret_b",
      },
    })
  }

  function resolveCustomerFromToken(authHeader) {
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : null
    if (!token || state.revokedTokens.has(token) || token === EXPIRED_TOKEN) {
      return null
    }
    if (token === TOKEN_A) return { token, customer: CUSTOMER_A }
    if (token === TOKEN_B) return { token, customer: CUSTOMER_B }
    return null
  }

  before(async () => {
    resetScenarioState()

    backendServer = createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1")
      const { pathname, searchParams } = url
      const reply = (data, status = 200) =>
        res
          .writeHead(status, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          })
          .end(JSON.stringify(data))

      if (pathname === "/store/product-categories") {
        return reply({ product_categories: [], count: 0, offset: 0, limit: 100 })
      }
      if (pathname === "/store/regions") {
        return reply({
          regions: [
            {
              id: "reg_iran",
              name: "Iran",
              currency_code: "irr",
              countries: [{ iso_2: "ir", display_name: "Iran" }],
            },
          ],
          count: 1,
          offset: 0,
          limit: 20,
        })
      }

      if (pathname === "/store/auth/otp/request" && req.method === "POST") {
        await readJsonBody(req)
        return reply({ success: true })
      }

      if (pathname === "/store/auth/otp/verify" && req.method === "POST") {
        const body = await readJsonBody(req)
        const customer =
          body.phone === CUSTOMER_B.phone ? CUSTOMER_B : CUSTOMER_A
        const token = customer.id === CUSTOMER_B.id ? TOKEN_B : TOKEN_A
        state.revokedTokens.delete(token)
        return reply({ token, customer })
      }

      if (pathname === "/auth/session" && req.method === "DELETE") {
        const resolved = resolveCustomerFromToken(req.headers.authorization)
        if (resolved) {
          state.revokedTokens.add(resolved.token)
        }
        return reply({ success: true })
      }

      if (pathname === "/store/customers/me") {
        state.customerMeCalls += 1
        if (state.customerMeGate) {
          state.customerMeGateStarted?.release()
          await state.customerMeGate.promise
        }
        if (state.nextCustomerMeErrorStatus !== null) {
          const errorStatus = state.nextCustomerMeErrorStatus
          state.nextCustomerMeErrorStatus = null
          return reply({ message: "Transient upstream failure" }, errorStatus)
        }
        const resolved = resolveCustomerFromToken(req.headers.authorization)
        if (!resolved) {
          return reply({ message: "Unauthorized" }, 401)
        }
        return reply({ customer: resolved.customer })
      }

      if (pathname === "/payment/gateways/sep/callback") {
        state.checkoutCallbackHits += 1
        const resultId = searchParams.get("result_id") || "ckad_success_a"
        res.writeHead(302, {
          Location: `${storefrontOrigin}/payment-result?result_id=${encodeURIComponent(resultId)}`,
          "Cache-Control": "no-store",
        })
        return res.end()
      }

      if (pathname === "/payment/wallet/sep/callback") {
        state.walletCallbackHits += 1
        const topUpId = searchParams.get("top_up_id") || "wtu_success_a"
        res.writeHead(302, {
          Location: `${storefrontOrigin}/payment-result?type=wallet_top_up&top_up_id=${encodeURIComponent(topUpId)}`,
          "Cache-Control": "no-store",
        })
        return res.end()
      }

      if (pathname.startsWith("/store/payment/results/")) {
        const resultId = decodeURIComponent(
          pathname.slice("/store/payment/results/".length),
        )
        const resolved = resolveCustomerFromToken(req.headers.authorization)
        state.paymentResultCalls.push({
          resultId,
          customerId: resolved?.customer.id ?? null,
        })
        if (state.paymentResultGate) {
          state.paymentResultGateStarted?.release()
          await state.paymentResultGate.promise
        }
        const entry = state.checkoutResults.get(resultId)
        if (!resolved || !entry || entry.customerId !== resolved.customer.id) {
          return reply(
            {
              success: false,
              status: "unknown",
              message: "اطلاعات پرداخت پیدا نشد.",
            },
            404,
          )
        }
        return reply(entry.payload)
      }

      if (pathname.startsWith("/store/wallet/top-up/")) {
        const topUpId = decodeURIComponent(
          pathname.slice("/store/wallet/top-up/".length),
        )
        const resolved = resolveCustomerFromToken(req.headers.authorization)
        state.walletTopUpCalls.push({
          topUpId,
          customerId: resolved?.customer.id ?? null,
        })
        if (state.walletTopUpGate) {
          state.walletTopUpGateStarted?.release()
          await state.walletTopUpGate.promise
        }
        if (!resolved) {
          return reply({ message: "Unauthorized" }, 401)
        }
        const entry = state.walletTopUps.get(topUpId)
        if (!entry) {
          return reply({ message: "Not found" }, 404)
        }
        if (entry.customerId !== resolved.customer.id) {
          return reply(
            { message: "این شارژ کیف پول متعلق به مشتری وارد شده نیست." },
            403,
          )
        }
        return reply({ top_up: entry.top_up })
      }

      if (pathname === "/store/customers/me/wallet") {
        const resolved = resolveCustomerFromToken(req.headers.authorization)
        if (!resolved) return reply({ message: "Unauthorized" }, 401)
        return reply({
          wallet: {
            account: {
              id: "sca_a",
              customer_id: resolved.customer.id,
              currency_code: "irr",
              balance: 150_000,
            },
            accounts: [],
            balance: 150_000,
            currency_code: "irr",
          },
        })
      }

      if (pathname === "/store/customers/me/wallet/transactions") {
        return reply({ transactions: [], count: 0, limit: 10, offset: 0 })
      }
      if (pathname === "/store/wallet/top-ups") {
        return reply({ top_ups: [], count: 0, limit: 10, offset: 0 })
      }
      if (pathname === "/store/store-credit-accounts") {
        return reply({
          store_credit_accounts: [],
          count: 0,
          offset: 0,
          limit: 10,
        })
      }

      if (pathname.includes("sep-payment") || pathname.includes("top-up/initiate")) {
        state.mutations.paymentInitiations += 1
        return reply({ message: "Unexpected payment initiation" }, 500)
      }
      if (pathname.includes("complete") || pathname.includes("capture")) {
        state.mutations.paymentSettlements += 1
        return reply({ message: "Unexpected settlement mutation" }, 500)
      }
      if (pathname.includes("credit") && req.method === "POST") {
        state.mutations.walletCredits += 1
        return reply({ message: "Unexpected wallet credit mutation" }, 500)
      }

      return reply({ message: `Unhandled fixture route: ${pathname}` }, 404)
    })

    gatewayServer = createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1")
      const flow = url.searchParams.get("flow") || "checkout"
      const targetId = url.searchParams.get("id") || "ckad_success_a"
      const callbackUrl =
        flow === "wallet"
          ? `${storefrontOrigin}/api/commerce/payment/wallet/sep/callback?trx=trx_fx&top_up_id=${encodeURIComponent(targetId)}`
          : `${storefrontOrigin}/api/commerce/payment/gateways/sep/callback?trx=trx_fx&result_id=${encodeURIComponent(targetId)}`

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      res.end(`<!doctype html>
<html>
  <body>
    <h1>Synthetic SEP Gateway</h1>
    <a id="return-link" href="${callbackUrl}">Return to Storefront</a>
  </body>
</html>`)
    })

    const backendPort = await listenLocal(backendServer, "127.0.0.1")
    backendOrigin = `http://127.0.0.1:${backendPort}`
    const gatewayPort = await listenLocal(gatewayServer, "127.0.0.1")
    gatewayOrigin = `http://127.0.0.1:${gatewayPort}`

    // Find a free port for the internal Next.js server
    const nextProbe = createServer()
    const nextPort = await listenLocal(nextProbe, "127.0.0.1")
    await new Promise((resolve) => nextProbe.close(resolve))

    proxyServer = createServer(async (req, res) => {
      const parsed = new URL(req.url, "http://localhost")
      requestLogs.push({
        method: req.method,
        pathname: parsed.pathname,
        search: parsed.search,
        cookies: parseCookies(req.headers.cookie),
      })

      if (
        req.method === "GET" &&
        parsed.pathname === "/api/app/customer/me" &&
        state.bridgeGate
      ) {
        state.bridgeGateStarted?.release()
        await state.bridgeGate.promise
      }

      const proxyReq = httpRequest(
        {
          hostname: "127.0.0.1",
          port: nextPort,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers)
          proxyRes.pipe(res)
        },
      )
      proxyReq.on("error", (err) => {
        if (!res.headersSent) {
          res.writeHead(502).end(String(err))
        }
      })
      req.pipe(proxyReq)
    })

    const proxyPort = await listenLocal(proxyServer)
    storefrontOrigin = `http://localhost:${proxyPort}`

    storefront = startFixtureStorefront(nextPort, {
      ...process.env,
      NODE_ENV: "development",
      MEDUSA_INTERNAL_URL: backendOrigin,
      STRAPI_INTERNAL_URL: backendOrigin,
      STRAPI_API_TOKEN: "",
      NEXT_PUBLIC_BASE_URL: storefrontOrigin,
      NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_fixture_test",
    })
    let serverLog = ""
    for (const stream of [
      storefront.processHandle.stdout,
      storefront.processHandle.stderr,
    ]) {
      stream?.on("data", (chunk) => {
        serverLog = (serverLog + chunk).slice(-20_000)
      })
    }

    for (let attempt = 0; ; attempt += 1) {
      if (storefront.processHandle.exitCode !== null || attempt > 80) {
        throw new Error(
          `Fixture Storefront did not become ready (exit=${storefront.processHandle.exitCode}):\n${serverLog}`,
        )
      }
      try {
        const probeRes = await fetch(`${storefrontOrigin}/account`, {
          signal: AbortSignal.timeout(2000),
        })
        if (probeRes.ok) break
      } catch {
        // Storefront is still starting up.
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    // Warm the /payment-result route once before running timed browser cases
    await fetch(`${storefrontOrigin}/payment-result`, {
      signal: AbortSignal.timeout(10_000),
    })

    browser = await chromium.launch({ channel: "chrome" })
  })

  after(async () => {
    await browser?.close()
    await storefront?.stop()
    await new Promise((resolve) =>
      proxyServer ? proxyServer.close(() => resolve()) : resolve(),
    )
    await new Promise((resolve) =>
      gatewayServer ? gatewayServer.close(() => resolve()) : resolve(),
    )
    await new Promise((resolve) =>
      backendServer ? backendServer.close(() => resolve()) : resolve(),
    )
  })

  async function withContext(fn) {
    const context = await browser.newContext()
    try {
      const page = await context.newPage()
      await fn({ context, page })
    } finally {
      await context.close()
    }
  }

  async function signInViaOtpUi(page, context, phone = CUSTOMER_A.phone) {
    await page.goto(`${storefrontOrigin}/account`, {
      waitUntil: "domcontentloaded",
    })
    await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })
    const phoneInput = page.getByTestId("account-phone-input")
    await phoneInput.waitFor({ timeout: 20_000 })
    await phoneInput.fill(phone)
    await page.getByTestId("account-otp-submit-button").click()

    const otpInput = page.getByTestId("account-otp-input")
    await otpInput.waitFor({ timeout: 20_000 })
    await otpInput.pressSequentially("123456")
    await page.getByTestId("account-otp-submit-button").click()
    await page.waitForURL("**/account/profile", {
      timeout: 20_000,
      waitUntil: "domcontentloaded",
    })
    await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })

    const cookies = await context.cookies(storefrontOrigin)
    const jwtCookie = cookies.find((cookie) => cookie.name === "_medusa_jwt")
    assert.ok(jwtCookie, "Expected _medusa_jwt cookie after OTP sign-in")
    assert.equal(jwtCookie.httpOnly, true)
    assert.equal(jwtCookie.sameSite, "Strict")
  }

  async function returnThroughSyntheticGateway(page, flow, id) {
    await page.goto(
      `${gatewayOrigin}/gateway?flow=${encodeURIComponent(flow)}&id=${encodeURIComponent(id)}`,
      { waitUntil: "domcontentloaded" },
    )
    await page.locator("#return-link").click()
  }

  function assertNoMutations() {
    assert.equal(state.mutations.paymentInitiations, 0)
    assert.equal(state.mutations.paymentSettlements, 0)
    assert.equal(state.mutations.walletCredits, 0)
  }

  function assertCrossSiteStrictOmissionAndRecovery(
    callbackPath,
    expectedJwt,
    expectedCartId,
  ) {
    const callbackReq = requestLogs.find(
      (entry) => entry.method === "GET" && entry.pathname === callbackPath,
    )
    assert.ok(callbackReq, `Expected callback GET ${callbackPath}`)
    assert.equal(
      callbackReq.cookies._medusa_jwt,
      undefined,
      "Strict _medusa_jwt must be omitted on cross-site callback GET",
    )

    const initialDocReq = requestLogs.find(
      (entry) => entry.method === "GET" && entry.pathname === "/payment-result",
    )
    assert.ok(initialDocReq, "Expected initial GET /payment-result")
    assert.equal(
      initialDocReq.cookies._medusa_jwt,
      undefined,
      "Strict _medusa_jwt must be omitted on redirected GET /payment-result",
    )
    if (expectedCartId) {
      assert.equal(
        initialDocReq.cookies._medusa_cart_id,
        undefined,
        "Strict _medusa_cart_id must be omitted on redirected GET /payment-result",
      )
    }

    const meRequests = requestLogs.filter(
      (entry) =>
        entry.method === "GET" && entry.pathname === "/api/app/customer/me",
    )
    assert.equal(
      meRequests.length,
      1,
      `Expected exactly 1 bounded same-origin session recheck, got ${meRequests.length}`,
    )
    assert.equal(
      meRequests[0].cookies._medusa_jwt,
      expectedJwt,
      "Same-origin /api/app/customer/me recheck must carry Strict _medusa_jwt",
    )
  }

  describe("ORDER-25: checkout SEP return session recovery", () => {
    test("1. signed-in checkout success return omits Strict cookies on initial GET, defers result fetch until recheck, restores session & result without reload, and clears matching cart", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context)
        await context.addCookies([
          {
            name: "_medusa_cart_id",
            value: "cart_sep_a_1",
            url: storefrontOrigin,
            httpOnly: true,
            sameSite: "Strict",
          },
        ])

        // Hold the same-origin session bridge to observe deferred UI & network behavior
        requestLogs.length = 0
        state.customerMeCalls = 0
        state.customerMeGate = createGate()
        state.customerMeGateStarted = createGate()

        const navPromise = returnThroughSyntheticGateway(
          page,
          "checkout",
          "ckad_success_a",
        )
        await page.waitForURL("**/payment-result?result_id=ckad_success_a", {
          waitUntil: "domcontentloaded",
        })
        await state.customerMeGateStarted.promise

        // While session check is unresolved: loading state shown, no sign-in prompt, no result fetch
        await page.getByText("در حال دریافت نتیجه پرداخت...").waitFor()
        await page.getByTestId("nav-account-placeholder").waitFor()
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        assert.equal(state.paymentResultCalls.length, 0)

        // Release same-origin session recheck
        state.customerMeGate.release()
        await navPromise

        // Session and result recover without reload
        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "پرداخت با موفقیت انجام شد" })
          .waitFor({ timeout: 20_000 })
        await page.getByText("STRK-1001", { exact: true }).waitFor()
        await page.getByText("000991122", { exact: true }).waitFor()

        // Matching cart cookie cleared
        await page.waitForFunction(async () => true)
        for (let i = 0; i < 20; i += 1) {
          const cookies = await context.cookies(storefrontOrigin)
          if (!cookies.some((c) => c.name === "_medusa_cart_id")) break
          await new Promise((r) => setTimeout(r, 100))
        }
        const remainingCookies = await context.cookies(storefrontOrigin)
        assert.equal(
          remainingCookies.some((c) => c.name === "_medusa_cart_id"),
          false,
          "Expected confirmed checkout cart cookie to be cleared",
        )

        assert.equal(state.checkoutCallbackHits, 1)
        assert.equal(state.walletCallbackHits, 0)
        assert.equal(state.paymentResultCalls.length >= 1, true)
        assert.equal(state.walletTopUpCalls.length, 0)
        assertCrossSiteStrictOmissionAndRecovery(
          "/api/commerce/payment/gateways/sep/callback",
          TOKEN_A,
          "cart_sep_a_1",
        )
        assertNoMutations()
      })
    })

    test("2. guest visiting checkout result defers prompt while checking, resolves to sign-in prompt, and never fetches protected result", async () => {
      resetScenarioState()
      await withContext(async ({ page }) => {
        state.bridgeGate = createGate()
        state.bridgeGateStarted = createGate()

        const gotoPromise = page.goto(
          `${storefrontOrigin}/payment-result?result_id=ckad_success_a`,
          { waitUntil: "domcontentloaded" },
        )
        await state.bridgeGateStarted.promise
        await page.getByText("در حال دریافت نتیجه پرداخت...").waitFor()
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        assert.equal(state.paymentResultCalls.length, 0)

        state.bridgeGate.release()
        await gotoPromise

        await page
          .getByTestId("payment-result-sign-in-prompt")
          .waitFor({ timeout: 20_000 })
        await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })
        const signInHref = await page
          .getByTestId("payment-result-sign-in-link")
          .getAttribute("href")
        assert.equal(
          signInHref,
          `/account?callbackUrl=${encodeURIComponent("/payment-result?result_id=ckad_success_a")}`,
        )
        assert.equal(state.paymentResultCalls.length, 0)
        assertNoMutations()
      })
    })

    test("3. expired or invalid Strict cookie resolves to sign-in prompt without protected checkout result fetch", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await context.addCookies([
          {
            name: "_medusa_jwt",
            value: EXPIRED_TOKEN,
            url: storefrontOrigin,
            httpOnly: true,
            sameSite: "Strict",
          },
        ])

        await returnThroughSyntheticGateway(page, "checkout", "ckad_success_a")
        await page.waitForURL("**/payment-result?result_id=ckad_success_a", {
          waitUntil: "domcontentloaded",
        })
        await page
          .getByTestId("payment-result-sign-in-prompt")
          .waitFor({ timeout: 20_000 })
        await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })

        assert.equal(state.paymentResultCalls.length, 0)
        assertCrossSiteStrictOmissionAndRecovery(
          "/api/commerce/payment/gateways/sep/callback",
          EXPIRED_TOKEN,
        )
        assertNoMutations()
      })
    })

    test("4. transient 503 session-read failure shows retryable error instead of sign-in prompt and recovers on retry", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context)
        requestLogs.length = 0
        state.nextCustomerMeErrorStatus = 503

        await returnThroughSyntheticGateway(page, "checkout", "ckad_success_a")
        await page.waitForURL("**/payment-result?result_id=ckad_success_a", {
          waitUntil: "domcontentloaded",
        })

        await page
          .getByTestId("payment-result-session-error")
          .waitFor({ timeout: 20_000 })
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        assert.equal(state.paymentResultCalls.length, 0)
        assertCrossSiteStrictOmissionAndRecovery(
          "/api/commerce/payment/gateways/sep/callback",
          TOKEN_A,
        )

        // Manual retry succeeds without page reload
        await page.getByTestId("payment-result-session-retry").click()
        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "پرداخت با موفقیت انجام شد" })
          .waitFor({ timeout: 20_000 })
        assert.equal(state.paymentResultCalls.length >= 1, true)
        assertNoMutations()
      })
    })

    test("5. result owned by another customer does not leak Customer B data after recovering Customer A", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context, CUSTOMER_A.phone)
        requestLogs.length = 0

        await returnThroughSyntheticGateway(page, "checkout", "ckad_owned_b")
        await page.waitForURL("**/payment-result?result_id=ckad_owned_b", {
          waitUntil: "domcontentloaded",
        })

        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "وضعیت پرداخت مشخص نیست" })
          .waitFor({ timeout: 20_000 })
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        const bodyText = await page.locator("body").innerText()
        assert.equal(bodyText.includes("STRK-SECRET-B"), false)
        assert.equal(bodyText.includes("order_secret_b"), false)
        assert.equal(state.paymentResultCalls[0]?.customerId, CUSTOMER_A.id)
        assertNoMutations()
      })
    })

    test("6. logout during recovery prevents restoring Customer A or exposing result", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context, CUSTOMER_A.phone)
        requestLogs.length = 0
        state.customerMeGate = createGate()
        state.customerMeGateStarted = createGate()

        const navPromise = returnThroughSyntheticGateway(
          page,
          "checkout",
          "ckad_success_a",
        )
        await page.waitForURL("**/payment-result?result_id=ckad_success_a", {
          waitUntil: "domcontentloaded",
        })
        await state.customerMeGateStarted.promise

        // Simulate concurrent logout (backend revokes token + browser cookie cleared) before bridge completes
        state.revokedTokens.add(TOKEN_A)
        await context.clearCookies()
        state.customerMeGate.release()
        await navPromise

        await page
          .getByTestId("payment-result-sign-in-prompt")
          .waitFor({ timeout: 20_000 })
        await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })
        assert.equal(state.paymentResultCalls.length, 0)
        assertNoMutations()
      })

      // Also verify UI logout while an in-flight checkout result read is pending after recovery
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context, CUSTOMER_A.phone)
        requestLogs.length = 0
        state.paymentResultGate = createGate()
        state.paymentResultGateStarted = createGate()

        await returnThroughSyntheticGateway(page, "checkout", "ckad_success_a")
        await page.waitForURL("**/payment-result?result_id=ckad_success_a", {
          waitUntil: "domcontentloaded",
        })
        await state.paymentResultGateStarted.promise
        await page.getByTestId("nav-account-trigger").click()
        await page.getByTestId("nav-account-logout-button").click()
        await page.waitForURL("**/account", {
          timeout: 20_000,
          waitUntil: "domcontentloaded",
        })
        state.paymentResultGate.release()

        await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })
        assertNoMutations()
      })
    })
  })

  describe("TOPUP-27: wallet top-up SEP return session recovery", () => {
    test("7. signed-in wallet top-up success return omits Strict cookies on initial GET, defers top-up fetch until recheck, and displays result without reload or extra credits", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context)
        requestLogs.length = 0
        state.customerMeGate = createGate()
        state.customerMeGateStarted = createGate()

        const navPromise = returnThroughSyntheticGateway(
          page,
          "wallet",
          "wtu_success_a",
        )
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_success_a",
          { waitUntil: "domcontentloaded" },
        )
        await state.customerMeGateStarted.promise

        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        assert.equal(state.walletTopUpCalls.length, 0)

        state.customerMeGate.release()
        await navPromise

        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "شارژ کیف پول موفق بود" })
          .waitFor({ timeout: 20_000 })
        await page.getByText("WTU-REF-1001", { exact: true }).waitFor()
        await page.getByText("000445566", { exact: true }).waitFor()

        assert.equal(state.walletCallbackHits, 1)
        assert.equal(state.checkoutCallbackHits, 0)
        assert.equal(state.walletTopUpCalls.length >= 1, true)
        assert.equal(state.paymentResultCalls.length, 0)
        assertCrossSiteStrictOmissionAndRecovery(
          "/api/commerce/payment/wallet/sep/callback",
          TOKEN_A,
        )
        assertNoMutations()
      })
    })

    test("8. signed-in wallet top-up cancellation return recovers session and renders canceled state with zero credits", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context)
        requestLogs.length = 0

        await returnThroughSyntheticGateway(
          page,
          "wallet",
          "wtu_cancelled_a",
        )
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_cancelled_a",
          { waitUntil: "domcontentloaded" },
        )

        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "شارژ کیف پول لغو شد" })
          .waitFor({ timeout: 20_000 })
        await page.getByText("WTU-REF-CANCEL", { exact: true }).waitFor()

        assert.equal(state.walletCallbackHits, 1)
        assert.equal(state.checkoutCallbackHits, 0)
        assertCrossSiteStrictOmissionAndRecovery(
          "/api/commerce/payment/wallet/sep/callback",
          TOKEN_A,
        )
        assertNoMutations()
      })
    })

    test("9. guest visiting wallet top-up result sees sign-in prompt after deferred check and makes no top-up API request", async () => {
      resetScenarioState()
      await withContext(async ({ page }) => {
        state.bridgeGate = createGate()
        state.bridgeGateStarted = createGate()

        const gotoPromise = page.goto(
          `${storefrontOrigin}/payment-result?type=wallet_top_up&top_up_id=wtu_success_a`,
          { waitUntil: "domcontentloaded" },
        )
        await state.bridgeGateStarted.promise
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        assert.equal(state.walletTopUpCalls.length, 0)

        state.bridgeGate.release()
        await gotoPromise

        await page
          .getByTestId("payment-result-sign-in-prompt")
          .waitFor({ timeout: 20_000 })
        const signInHref = await page
          .getByTestId("payment-result-sign-in-link")
          .getAttribute("href")
        assert.equal(
          signInHref,
          `/account?callbackUrl=${encodeURIComponent("/payment-result?type=wallet_top_up&top_up_id=wtu_success_a")}`,
        )
        assert.equal(state.walletTopUpCalls.length, 0)
        assertNoMutations()
      })
    })

    test("10. expired or invalid Strict cookie on wallet return resolves to sign-in prompt without protected top-up request", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await context.addCookies([
          {
            name: "_medusa_jwt",
            value: EXPIRED_TOKEN,
            url: storefrontOrigin,
            httpOnly: true,
            sameSite: "Strict",
          },
        ])

        await returnThroughSyntheticGateway(page, "wallet", "wtu_success_a")
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_success_a",
          { waitUntil: "domcontentloaded" },
        )
        await page
          .getByTestId("payment-result-sign-in-prompt")
          .waitFor({ timeout: 20_000 })
        assert.equal(state.walletTopUpCalls.length, 0)
        assertCrossSiteStrictOmissionAndRecovery(
          "/api/commerce/payment/wallet/sep/callback",
          EXPIRED_TOKEN,
        )
        assertNoMutations()
      })
    })

    test("11. transient 503 session failure on wallet return shows retryable error and recovers result on retry", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context)
        requestLogs.length = 0
        state.nextCustomerMeErrorStatus = 503

        await returnThroughSyntheticGateway(page, "wallet", "wtu_success_a")
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_success_a",
          { waitUntil: "domcontentloaded" },
        )

        await page
          .getByTestId("payment-result-session-error")
          .waitFor({ timeout: 20_000 })
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        assert.equal(state.walletTopUpCalls.length, 0)

        await page.getByTestId("payment-result-session-retry").click()
        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "شارژ کیف پول موفق بود" })
          .waitFor({ timeout: 20_000 })
        assert.equal(state.walletTopUpCalls.length >= 1, true)
        assertNoMutations()
      })
    })

    test("12. top-up owned by another customer does not leak Customer B data after recovering Customer A", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context, CUSTOMER_A.phone)
        requestLogs.length = 0

        await returnThroughSyntheticGateway(page, "wallet", "wtu_owned_b")
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_owned_b",
          { waitUntil: "domcontentloaded" },
        )

        await page.getByTestId("nav-account-trigger").waitFor({ timeout: 20_000 })
        await page
          .getByRole("heading", { name: "وضعیت پرداخت مشخص نیست" })
          .waitFor({ timeout: 20_000 })
        assert.equal(
          await page.getByTestId("payment-result-sign-in-prompt").count(),
          0,
        )
        const bodyText = await page.locator("body").innerText()
        assert.equal(bodyText.includes("WTU-SECRET-B"), false)
        assert.equal(bodyText.includes("777666555"), false)
        assert.equal(state.walletTopUpCalls[0]?.customerId, CUSTOMER_A.id)
        assertNoMutations()
      })
    })

    test("13. logout during wallet top-up recovery prevents restoring Customer A or exposing top-up", async () => {
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context, CUSTOMER_A.phone)
        requestLogs.length = 0
        state.customerMeGate = createGate()
        state.customerMeGateStarted = createGate()

        const navPromise = returnThroughSyntheticGateway(
          page,
          "wallet",
          "wtu_success_a",
        )
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_success_a",
          { waitUntil: "domcontentloaded" },
        )
        await state.customerMeGateStarted.promise

        state.revokedTokens.add(TOKEN_A)
        await context.clearCookies()
        state.customerMeGate.release()
        await navPromise

        await page
          .getByTestId("payment-result-sign-in-prompt")
          .waitFor({ timeout: 20_000 })
        await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })
        assert.equal(state.walletTopUpCalls.length, 0)
        assertNoMutations()
      })

      // Also verify UI logout while an in-flight wallet top-up read is pending after recovery
      resetScenarioState()
      await withContext(async ({ context, page }) => {
        await signInViaOtpUi(page, context, CUSTOMER_A.phone)
        requestLogs.length = 0
        state.walletTopUpGate = createGate()
        state.walletTopUpGateStarted = createGate()

        await returnThroughSyntheticGateway(page, "wallet", "wtu_success_a")
        await page.waitForURL(
          "**/payment-result?type=wallet_top_up&top_up_id=wtu_success_a",
          { waitUntil: "domcontentloaded" },
        )
        await state.walletTopUpGateStarted.promise
        await page.getByTestId("nav-account-trigger").click()
        await page.getByTestId("nav-account-logout-button").click()
        await page.waitForURL("**/account", {
          timeout: 20_000,
          waitUntil: "domcontentloaded",
        })
        state.walletTopUpGate.release()

        await page.getByTestId("nav-account-link").waitFor({ timeout: 20_000 })
        assertNoMutations()
      })
    })
  })
})

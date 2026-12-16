import { execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createServer as createHttpServer } from "node:http"
import { createRequire } from "node:module"
import { createConnection, createServer, type AddressInfo } from "node:net"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import loadMedusa from "@medusajs/medusa/loaders/index"
import {
  completeCartWorkflow,
  createApiKeysWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRatesWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../src/modules/payment-jibimo/utils"
import { PAYMENT_RESULT_MODULE } from "../../src/modules/payment-result"
import type PaymentResultService from "../../src/modules/payment-result/service"
import { completeVerifiedJibimoPaymentWorkflow } from "../../src/workflows/cart/complete-verified-jibimo"

const medusaRequire = createRequire(require.resolve("@medusajs/medusa/package.json"))
type ExpressApp = Parameters<typeof loadMedusa>[0]["expressApp"]

jest.setTimeout(180_000)

const execFileAsync = promisify(execFile)
const storefrontBrowser = process.env.SEP_STOREFRONT_PLAYWRIGHT_MODULE
const itBrowser = storefrontBrowser ? it : it.skip

const formatToman = (rialAmount: number) =>
  `${new Intl.NumberFormat("fa-IR").format(rialAmount / 10)} تومان`

type JibimoSessionCall = {
  paymentCollectionId: string
  status: number
  submittedRevision?: string
  returnedRevision?: string
  code?: string
}

function checkTestService(url: URL, defaultPort: number) {
  return new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || defaultPort) })
    socket.setTimeout(2_000, () => socket.destroy(new Error("Local test service timed out.")))
    socket.once("error", reject)
    socket.once("connect", () => {
      socket.destroy()
      resolve()
    })
  })
}

describe("Cart repricing and quote enforcement on legacy Jibimo provider", () => {
  let app: { container: any; baseUrl: string; shutdown: () => Promise<void> }
  let regionId: string
  let salesChannelId: string
  let publishableKey: string
  let freeShippingOptionId: string
  let adminToken: string
  let jibimoSessionAudit: { cartId: string; calls: JibimoSessionCall[] } | undefined

  beforeAll(async () => {
    const db = process.env.SEP_INTEGRATION_DATABASE_URL
    const redis = process.env.SEP_INTEGRATION_REDIS_URL
    if (!db || !redis) throw new Error("Set SEP_INTEGRATION_DATABASE_URL and SEP_INTEGRATION_REDIS_URL.")
    const dbUrl = new URL(db)
    const redisUrl = new URL(redis)
    const loopback = ["localhost", "127.0.0.1", "[::1]"]
    if (!loopback.includes(dbUrl.hostname) || dbUrl.pathname !== "/sep_integration_local" || !loopback.includes(redisUrl.hostname) || redisUrl.pathname !== "/15") {
      throw new Error("Requires sep_integration_local and Redis DB 15.")
    }
    await checkTestService(dbUrl, 5432)
    await checkTestService(redisUrl, 6379)

    const envKeys = [
      "DATABASE_URL", "REDIS_URL", "PAYMENT_PROVIDER_MODE", "JIBIMO_PROVIDER_MODE",
      "JIBIMO_MOCK_ENABLED", "SEP_TEST_PROVIDER", "SEP_PROVIDER_MODE",
      "STOREFRONT_PUBLIC_ORIGIN", "JWT_SECRET", "SMS_PROVIDER", "BACKEND_PUBLIC_URL",
    ] as const
    const previous = new Map<string, string | undefined>(envKeys.map((k) => [k, process.env[k]]))

    process.env.DATABASE_URL = db
    process.env.REDIS_URL = redis
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    delete process.env.JIBIMO_PROVIDER_MODE
    process.env.JIBIMO_MOCK_ENABLED = "true"
    process.env.SEP_TEST_PROVIDER = "true"
    process.env.SEP_PROVIDER_MODE = "disabled"
    process.env.STOREFRONT_PUBLIC_ORIGIN = "http://127.0.0.1:8000"
    process.env.JWT_SECRET = "sep-test-jwt"
    process.env.SMS_PROVIDER = "disabled"

    const express: () => ExpressApp = medusaRequire("express")
    const expressApp = express()
    expressApp.use("/store/payment-collections/:id/payment-sessions", (req, res, next) => {
      const audit = jibimoSessionAudit
      if (!audit || req.method !== "POST") return next()
      const sendJson = res.json.bind(res)
      res.json = (body: any) => {
        const reqBody = (req as any).body ?? (req as any).validatedBody
        if (reqBody?.data?.cart_id === audit.cartId) {
          audit.calls.push({
            paymentCollectionId: req.params.id,
            status: res.statusCode,
            submittedRevision: typeof reqBody?.data?.quote_revision === "string" ? reqBody.data.quote_revision : undefined,
            returnedRevision: typeof body?.quote_revision === "string" ? body.quote_revision : undefined,
            code: typeof body?.code === "string" ? body.code : undefined,
          })
        }
        return sendJson(body)
      }
      next()
    })
    const server = createHttpServer(expressApp as any)
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", () => resolve())
    })
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    process.env.BACKEND_PUBLIC_URL = baseUrl
    const loaded = await loadMedusa({ directory: process.cwd(), expressApp })

    app = {
      container: loaded.container,
      baseUrl,
      async shutdown() {
        try {
          await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()))
          await loaded.shutdown()
        } finally {
          for (const [k, v] of previous) {
            if (v === undefined) delete process.env[k]
            else process.env[k] = v
          }
        }
      },
    }

    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `Jibimo reprice ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: regionId }, update: { payment_providers: [JIBIMO_PAYMENT_PROVIDER_ID] } },
    })
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `Jibimo ch ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `Jibimo key ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Jibimo loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Jibimo profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({ name: `Jibimo set ${suffix}`, type: "shipping" })
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    const { result: [zone] } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [{
          name: `Jibimo zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "ارسال رایگان",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: profile.id,
        provider_id: "manual_manual",
        type: { label: "Free", description: "Free", code: `free-${suffix}` },
        prices: [{ region_id: regionId, amount: 0 }],
        rules: [],
      }],
    })
    freeShippingOptionId = shippingOption.id

    const admin = await container.resolve(Modules.USER).createUsers({ email: `jibimo-admin-${suffix}@example.test` })
    adminToken = generateJwtToken(
      {
        actor_id: admin.id,
        actor_type: "user",
        auth_identity_id: `jibimo-admin-${suffix}`,
        app_metadata: { roles: ["role_super_admin"] },
      },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  it("enforces quote_revision, rejects stale quotes with 409 and refreshes payment collection, and creates session on updated quote", async () => {
    const suffix = randomUUID()
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({
      email: `jibimo-cust-${suffix}@example.test`,
      has_account: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `jcust-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )

    const { result: [prodA] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Jibimo A ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-a-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 40_000, currency_code: "irr" }],
          }],
        }],
      },
    })
    const { result: [prodB] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Jibimo B ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-b-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 60_000, currency_code: "irr" }],
          }],
        }],
      },
    })

    const storeFetch = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-publishable-api-key": publishableKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

    const adminPost = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(body),
      })

    const cart = (await (await storeFetch("/store/carts", {
      region_id: regionId,
      sales_channel_id: salesChannelId,
      email: customer.email,
      shipping_address: { address_1: "1 Street", city: "Tehran", country_code: "ir" },
    })).json()).cart

    await storeFetch(`/store/carts/${cart.id}/line-items`, { variant_id: prodA.variants[0].id, quantity: 1 })
    await storeFetch(`/store/carts/${cart.id}/line-items`, { variant_id: prodB.variants[0].id, quantity: 1 })
    await storeFetch(`/store/carts/${cart.id}/shipping-methods`, { option_id: freeShippingOptionId })

    const quote1 = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, {})).json()
    expect(quote1.cart.total).toBe(100_000)

    const pcResp = await storeFetch("/store/payment-collections", { cart_id: cart.id })
    expect(pcResp.status).toBe(200)
    const pc = (await pcResp.json()).payment_collection

    // Missing quote_revision -> 400
    const missingRev = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id },
    })
    expect(missingRev.status).toBe(400)

    // Create valid session at 100,000 IRR
    const okSession1 = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: quote1.quote_revision },
    })
    expect(okSession1.status).toBe(200)

    // Equal totals with changed line prices: 40k+60k -> 50k+50k
    expect((await adminPost(`/admin/products/${prodA.id}/variants/${prodA.variants[0].id}`, {
      prices: [{ amount: 50_000, currency_code: "irr" }],
    })).status).toBe(200)
    expect((await adminPost(`/admin/products/${prodB.id}/variants/${prodB.variants[0].id}`, {
      prices: [{ amount: 50_000, currency_code: "irr" }],
    })).status).toBe(200)

    const equalConflict = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: quote1.quote_revision },
    })
    expect(equalConflict.status).toBe(409)
    const equalConflictBody = await equalConflict.json()
    expect(equalConflictBody).toMatchObject({
      code: "cart_price_changed",
      previous_total: 100_000,
      current_total: 100_000,
    })

    // Stale session was invalidated despite equal total
    const paymentModule = app.container.resolve(Modules.PAYMENT)
    const refreshedCollection = await paymentModule.retrievePaymentCollection(pc.id, { relations: ["payment_sessions"] })
    expect(refreshedCollection.payment_sessions).toHaveLength(0)

    // Price increase 50k+50k -> 70k+50k (120,000 IRR)
    expect((await adminPost(`/admin/products/${prodA.id}/variants/${prodA.variants[0].id}`, {
      prices: [{ amount: 70_000, currency_code: "irr" }],
    })).status).toBe(200)

    const incConflict = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: equalConflictBody.quote_revision },
    })
    expect(incConflict.status).toBe(409)
    const incConflictBody = await incConflict.json()
    expect(incConflictBody).toMatchObject({
      code: "cart_price_changed",
      previous_total: 100_000,
      current_total: 120_000,
    })

    // Resubmit with new quote_revision -> 200 with session amount 120,000 IRR
    const okSession2 = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: incConflictBody.quote_revision },
    })
    expect(okSession2.status).toBe(200)
    const okBody = await okSession2.json()
    const jibSession = okBody.payment_collection.payment_sessions.find(
      (s: { provider_id: string }) => s.provider_id === JIBIMO_PAYMENT_PROVIDER_ID,
    )
    expect(Number(jibSession.amount)).toBe(120_000)
    expect(jibSession.data.payment_url).toBeTruthy()
  })

  it("preserves discounted pre-tax line pricing fields on 409 conflict and requires explicit reconfirmation", async () => {
    const suffix = randomUUID()
    const { container } = app
    const regions = container.resolve(Modules.REGION)
    const existingRegions = await regions.listRegions({}, { relations: ["countries"] })
    const assigned = new Set(existingRegions.flatMap((entry: any) => entry.countries?.map(({ iso_2 }: { iso_2: string }) => iso_2) ?? []))
    const country = (await regions.listCountries()).find(({ iso_2 }: { iso_2: string }) => !assigned.has(iso_2))
    if (!country) throw new Error("No unassigned country for isolated Jibimo tax/discount fixture")
    const taxCountryCode = country.iso_2

    const { result: [taxRegion] } = await createRegionsWorkflow(container).run({
      input: {
        regions: [{
          name: `Jibimo Tax ${suffix}`,
          currency_code: "irr",
          automatic_taxes: true,
          countries: [taxCountryCode],
        }],
      },
    })
    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: taxRegion.id },
        update: { payment_providers: [JIBIMO_PAYMENT_PROVIDER_ID], automatic_taxes: true },
      },
    })

    const taxModule = container.resolve(Modules.TAX)
    const [taxProvider] = await taxModule.listTaxProviders({ is_enabled: true })
    if (!taxProvider) throw new Error("No enabled tax provider found")
    const { result: [createdTaxRegion] } = await createTaxRegionsWorkflow(container).run({
      input: [{ country_code: taxCountryCode, provider_id: taxProvider.id }],
    })
    await createTaxRatesWorkflow(container).run({
      input: [{
        tax_region_id: createdTaxRegion.id,
        name: `VAT ${suffix}`,
        code: `VAT_${suffix.slice(0, 8)}`,
        rate: 10,
        is_default: true,
      }],
    })

    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const [defaultProfile] = await fulfillment.listShippingProfiles({ type: "default" }, { take: 1 })
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Jibimo Tax loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({ name: `Jibimo Tax set ${suffix}`, type: "shipping" })
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    const { result: [zone] } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [{
          name: `Jibimo Tax zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: taxCountryCode }],
        }],
      },
    })
    const { result: [taxFreeShippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "ارسال رایگان",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: defaultProfile.id,
        provider_id: "manual_manual",
        type: { label: "Free", description: "Free", code: `free-tax-${suffix}` },
        prices: [{ region_id: taxRegion.id, amount: 0 }],
        rules: [],
      }],
    })

    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email: `jibimo-tax-${suffix}@example.test`,
      has_account: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `jtax-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )

    const { result: [prod] } = await createProductsWorkflow(container).run({
      input: {
        products: [{
          title: `Jibimo Taxed ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-tax-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 100_000, currency_code: "irr" }],
          }],
        }],
      },
    })

    const promoCode = `JIB20_${suffix.slice(0, 6).toUpperCase()}`
    await createPromotionsWorkflow(container).run({
      input: {
        promotionsData: [{
          code: promoCode,
          type: "standard",
          status: "active",
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 20,
            currency_code: "irr",
          },
        }],
      },
    })

    const storePost = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-publishable-api-key": publishableKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

    const adminPost = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(body),
      })

    const cart = (await (await storePost("/store/carts", {
      region_id: taxRegion.id,
      sales_channel_id: salesChannelId,
      email: customer.email,
      shipping_address: { address_1: "1 Street", city: "Tehran", country_code: taxCountryCode },
    })).json()).cart

    await storePost(`/store/carts/${cart.id}/line-items`, { variant_id: prod.variants[0].id, quantity: 2 })
    await storePost(`/store/carts/${cart.id}/shipping-methods`, { option_id: taxFreeShippingOption.id })
    expect((await storePost(`/store/carts/${cart.id}/promotions`, { promo_codes: [promoCode] })).status).toBe(200)

    // Initial quote: qty 2 * 100,000 = 200,000 pre-tax; 20% discount = 40,000 -> 160,000 pre-tax; 10% VAT = 16,000 -> 176,000 total
    const initialQuote = await (await storePost(`/store/carts/${cart.id}/refresh-pricing`, {})).json()
    expect(Number(initialQuote.cart.total)).toBe(176_000)

    const pc = (await (await storePost("/store/payment-collections", { cart_id: cart.id })).json()).payment_collection

    // Change effective price: 100,000 -> 150,000 per unit
    // Refreshed: qty 2 * 150,000 = 300,000 pre-tax; 20% discount = 60,000 pre-tax; 10% VAT = 24,000 -> 264,000 total
    expect((await adminPost(`/admin/products/${prod.id}/variants/${prod.variants[0].id}`, {
      prices: [{ amount: 150_000, currency_code: "irr" }],
    })).status).toBe(200)

    // Submit stale quote -> HTTP 409 with all 6 checkout pricing fields
    const conflictResp = await storePost(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: initialQuote.quote_revision },
    })
    expect(conflictResp.status).toBe(409)
    const conflictBody = await conflictResp.json()
    expect(conflictBody).toMatchObject({
      type: "conflict",
      code: "cart_price_changed",
      previous_total: 176_000,
      current_total: 264_000,
    })

    const conflictItem = conflictBody.cart.items[0]
    expect(typeof conflictItem.subtotal).toBe("number")
    expect(typeof conflictItem.original_subtotal).toBe("number")
    expect(typeof conflictItem.tax_total).toBe("number")
    expect(typeof conflictItem.original_tax_total).toBe("number")
    expect(typeof conflictItem.discount_total).toBe("number")
    expect(typeof conflictItem.discount_tax_total).toBe("number")

    const preTaxLineTotal = conflictItem.subtotal - Math.max(0, conflictItem.discount_total - conflictItem.discount_tax_total)
    const preTaxUnitPrice = preTaxLineTotal / conflictItem.quantity
    expect(conflictItem.original_subtotal).toBe(300_000)
    expect(conflictItem.total).toBe(264_000)
    expect(preTaxLineTotal).toBe(240_000)
    expect(preTaxUnitPrice).toBe(120_000)

    // Explicit reconfirmation required: no payment session was created on 409
    const paymentModule = container.resolve(Modules.PAYMENT)
    const pcAfterConflict = await paymentModule.retrievePaymentCollection(pc.id, { relations: ["payment_sessions"] })
    expect(pcAfterConflict.payment_sessions).toHaveLength(0)

    // Resubmitting with refreshed quote_revision succeeds
    const confirmedResp = await storePost(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: conflictBody.quote_revision },
    })
    expect(confirmedResp.status).toBe(200)
    const confirmedBody = await confirmedResp.json()
    const jibSession = confirmedBody.payment_collection.payment_sessions.find(
      (s: { provider_id: string }) => s.provider_id === JIBIMO_PAYMENT_PROVIDER_ID,
    )
    expect(Number(jibSession.amount)).toBe(264_000)
    expect(jibSession.data.payment_url).toBeTruthy()
  })

  it("completes Jibimo orders via callback idempotently and recovers uncaptured payment through completeVerifiedJibimoPaymentWorkflow", async () => {
    const suffix = randomUUID()
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({
      email: `jibimo-cb-${suffix}@example.test`,
      has_account: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `jcb-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )

    const { result: [prod] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Jibimo CB ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-cb-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 50_000, currency_code: "irr" }],
          }],
        }],
      },
    })

    const storePost = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-publishable-api-key": publishableKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

    const setupCartWithSession = async () => {
      const cart = (await (await storePost("/store/carts", {
        region_id: regionId,
        sales_channel_id: salesChannelId,
        email: customer.email,
        shipping_address: { address_1: "1 Street", city: "Tehran", country_code: "ir" },
      })).json()).cart

      await storePost(`/store/carts/${cart.id}/line-items`, { variant_id: prod.variants[0].id, quantity: 1 })
      await storePost(`/store/carts/${cart.id}/shipping-methods`, { option_id: freeShippingOptionId })

      const quote = await (await storePost(`/store/carts/${cart.id}/refresh-pricing`, {})).json()
      expect(quote.cart.total).toBe(50_000)

      const pc = (await (await storePost("/store/payment-collections", { cart_id: cart.id })).json()).payment_collection
      const sessionResp = await storePost(`/store/payment-collections/${pc.id}/payment-sessions`, {
        provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
        data: { cart_id: cart.id, quote_revision: quote.quote_revision },
      })
      expect(sessionResp.status).toBe(200)
      const sessionBody = await sessionResp.json()
      const session = sessionBody.payment_collection.payment_sessions.find(
        (s: { provider_id: string }) => s.provider_id === JIBIMO_PAYMENT_PROVIDER_ID,
      )
      return { cartId: cart.id as string, paymentCollectionId: pc.id as string, session }
    }

    // Part A: Callback completion + duplicate success retry + trailing failure guard
    const firstFlow = await setupCartWithSession()
    const trx = firstFlow.session.data.trx as string

    const cb1 = await fetch(
      `${app.baseUrl}/payment/gateways/jibimo/callback?trx=${encodeURIComponent(trx)}&mock_status=success`,
      { redirect: "manual" },
    )
    const cb2 = await fetch(
      `${app.baseUrl}/payment/gateways/jibimo/callback?trx=${encodeURIComponent(trx)}&mock_status=success`,
      { redirect: "manual" },
    )
    const cbFailAfterSuccess = await fetch(
      `${app.baseUrl}/payment/gateways/jibimo/callback?trx=${encodeURIComponent(trx)}&mock_status=failed`,
      { redirect: "manual" },
    )

    expect(cb1.status).toBe(302)
    expect(cb2.status).toBe(302)
    expect(cbFailAfterSuccess.status).toBe(302)

    const loc1 = new URL(cb1.headers.get("location")!)
    const loc2 = new URL(cb2.headers.get("location")!)
    const loc3 = new URL(cbFailAfterSuccess.headers.get("location")!)
    const resultId = loc1.searchParams.get("result_id")
    expect(resultId).toBeTruthy()
    expect(loc1.origin).toBe("http://127.0.0.1:8000")
    expect(loc1.pathname).toBe("/payment-result")
    expect(loc2.searchParams.get("result_id")).toBe(resultId)
    expect(loc3.searchParams.get("result_id")).toBe(resultId)

    const resultResp = await fetch(`${app.baseUrl}/store/payment/results/${resultId}`, {
      headers: {
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${token}`,
      },
    })
    expect(resultResp.status).toBe(200)
    const resultBody = await resultResp.json()
    expect(resultBody).toMatchObject({
      success: true,
      status: "success",
      payment: {
        provider: "jibimo",
        currency_code: "irr",
        tracking_id: trx,
        cart_id: firstFlow.cartId,
      },
    })
    expect(Number(resultBody.payment.amount)).toBe(50_000)
    const orderId = resultBody.payment.order_id as string
    expect(orderId).toMatch(/^order_/)

    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orderLinks } = await query.graph({
      entity: "order_cart",
      fields: ["order_id"],
      filters: { cart_id: firstFlow.cartId },
    })
    expect(orderLinks).toHaveLength(1)
    expect(orderLinks[0].order_id).toBe(orderId)

    const paymentModule = app.container.resolve(Modules.PAYMENT)
    const pcAfterCallbacks = await paymentModule.retrievePaymentCollection(firstFlow.paymentCollectionId, {
      relations: ["payments", "payments.captures"],
    })
    expect(pcAfterCallbacks.payments).toHaveLength(1)
    expect(pcAfterCallbacks.payments![0].captures).toHaveLength(1)
    expect(Number(pcAfterCallbacks.payments![0].captures![0].amount)).toBe(50_000)

    // Part B: Already-completed order with an uncaptured payment recovers capture exactly once via workflow
    const recoveryFlow = await setupCartWithSession()
    const { errors: preCompleteErrors } = await completeCartWorkflow(app.container).run({
      input: { id: recoveryFlow.cartId },
      throwOnError: false,
    })
    expect(preCompleteErrors).toHaveLength(0)

    const pcBeforeRecovery = await paymentModule.retrievePaymentCollection(recoveryFlow.paymentCollectionId, {
      relations: ["payments", "payments.captures"],
    })
    expect(pcBeforeRecovery.payments).toHaveLength(1)
    expect(pcBeforeRecovery.payments![0].captured_at).toBeNull()
    expect(pcBeforeRecovery.payments![0].captures).toHaveLength(0)

    const verificationInput = {
      success: true,
      gateway: "jibimo" as const,
      mode: "mock" as const,
      transactionId: recoveryFlow.session.data.trx as string,
      providerReference: `mock_ref_${suffix.slice(0, 8)}`,
      reference: recoveryFlow.session.data.reference as string | undefined,
      amount: 50_000,
      currencyCode: "irr",
      cartId: recoveryFlow.cartId,
      customerId: customer.id,
      paymentCollectionId: recoveryFlow.paymentCollectionId,
      paymentSessionId: recoveryFlow.session.id as string,
    }

    const recoveryFirst = await completeVerifiedJibimoPaymentWorkflow(app.container).run({
      input: verificationInput,
    })
    const recoverySecond = await completeVerifiedJibimoPaymentWorkflow(app.container).run({
      input: verificationInput,
    })

    expect(recoveryFirst.result).toMatchObject({
      alreadyCompleted: true,
      order: null,
      orderId: expect.stringMatching(/^order_/),
    })
    expect(recoverySecond.result).toEqual(recoveryFirst.result)

    const { data: recoveryLinks } = await query.graph({
      entity: "order_cart",
      fields: ["order_id"],
      filters: { cart_id: recoveryFlow.cartId },
    })
    expect(recoveryLinks).toHaveLength(1)
    expect(recoveryLinks[0].order_id).toBe(recoveryFirst.result.orderId)

    const pcAfterRecovery = await paymentModule.retrievePaymentCollection(recoveryFlow.paymentCollectionId, {
      relations: ["payments", "payments.captures"],
    })
    expect(pcAfterRecovery.payments).toHaveLength(1)
    expect(pcAfterRecovery.payments![0].captures).toHaveLength(1)
    expect(Number(pcAfterRecovery.payments![0].captures![0].amount)).toBe(50_000)
  })

  it("handles overlapping concurrent successful Jibimo callbacks idempotently", async () => {
    const suffix = randomUUID()
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({
      email: `jibimo-race-${suffix}@example.test`,
      has_account: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `jrace-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )

    const { result: [prod] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Jibimo Race ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-race-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 50_000, currency_code: "irr" }],
          }],
        }],
      },
    })

    const storePost = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-publishable-api-key": publishableKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

    const cart = (await (await storePost("/store/carts", {
      region_id: regionId,
      sales_channel_id: salesChannelId,
      email: customer.email,
      shipping_address: { address_1: "1 Street", city: "Tehran", country_code: "ir" },
    })).json()).cart

    await storePost(`/store/carts/${cart.id}/line-items`, { variant_id: prod.variants[0].id, quantity: 1 })
    await storePost(`/store/carts/${cart.id}/shipping-methods`, { option_id: freeShippingOptionId })

    const quote = await (await storePost(`/store/carts/${cart.id}/refresh-pricing`, {})).json()
    expect(quote.cart.total).toBe(50_000)

    const pc = (await (await storePost("/store/payment-collections", { cart_id: cart.id })).json()).payment_collection
    const sessionResp = await storePost(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: quote.quote_revision },
    })
    expect(sessionResp.status).toBe(200)
    const sessionBody = await sessionResp.json()
    const session = sessionBody.payment_collection.payment_sessions.find(
      (s: { provider_id: string }) => s.provider_id === JIBIMO_PAYMENT_PROVIDER_ID,
    )
    const trx = session.data.trx as string

    const callbackUrl = `${app.baseUrl}/payment/gateways/jibimo/callback?trx=${encodeURIComponent(trx)}&mock_status=success`
    const [cb1, cb2] = await Promise.all([
      fetch(callbackUrl, { redirect: "manual" }),
      fetch(callbackUrl, { redirect: "manual" }),
    ])

    expect(cb1.status).toBe(302)
    expect(cb2.status).toBe(302)

    const loc1 = new URL(cb1.headers.get("location")!)
    const loc2 = new URL(cb2.headers.get("location")!)
    const resultId = loc1.searchParams.get("result_id")
    expect(resultId).toBeTruthy()
    expect(loc1.origin).toBe("http://127.0.0.1:8000")
    expect(loc1.pathname).toBe("/payment-result")
    expect(loc2.origin).toBe("http://127.0.0.1:8000")
    expect(loc2.pathname).toBe("/payment-result")
    expect(loc2.searchParams.get("result_id")).toBe(resultId)

    const resultResp = await fetch(`${app.baseUrl}/store/payment/results/${resultId}`, {
      headers: {
        "x-publishable-api-key": publishableKey,
        Authorization: `Bearer ${token}`,
      },
    })
    expect(resultResp.status).toBe(200)
    const resultBody = await resultResp.json()
    expect(resultBody).toMatchObject({
      success: true,
      status: "success",
      payment: {
        provider: "jibimo",
        currency_code: "irr",
        tracking_id: trx,
        cart_id: cart.id,
        order_id: expect.stringMatching(/^order_/),
      },
    })
    expect(Number(resultBody.payment.amount)).toBe(50_000)
    const orderId = resultBody.payment.order_id as string

    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orderLinks } = await query.graph({
      entity: "order_cart",
      fields: ["order_id"],
      filters: { cart_id: cart.id },
    })
    expect(orderLinks).toHaveLength(1)
    expect(orderLinks[0].order_id).toBe(orderId)

    const paymentModule = app.container.resolve(Modules.PAYMENT)
    const pcAfter = await paymentModule.retrievePaymentCollection(pc.id, {
      relations: ["payments", "payments.captures"],
    })
    expect(pcAfter.payments).toHaveLength(1)
    expect(pcAfter.payments![0].captures).toHaveLength(1)
    expect(Number(pcAfter.payments![0].captures![0].amount)).toBe(50_000)

    const resultService: PaymentResultService = app.container.resolve(PAYMENT_RESULT_MODULE)
    const storedResults = await resultService.listPaymentResults({ trx }, { take: 10 })
    expect(storedResults).toHaveLength(1)
    expect(storedResults[0]).toMatchObject({
      id: resultId,
      trx,
      status: "success",
      order_id: orderId,
    })
    expect(Number(storedResults[0].amount)).toBe(50_000)
  })

  itBrowser("CHECKOUT-BROWSER-02: recovers from 409 on legacy mock Jibimo with taxed discounted qty > 1 line and creates 1 session on 2nd click", async () => {
    const suffix = randomUUID()
    const { container } = app
    const regions = container.resolve(Modules.REGION)
    const existingRegions = await regions.listRegions({}, { relations: ["countries"] })
    const assigned = new Set(existingRegions.flatMap((entry: any) => entry.countries?.map(({ iso_2 }: { iso_2: string }) => iso_2) ?? []))
    const country = (await regions.listCountries()).find(({ iso_2 }: { iso_2: string }) => !assigned.has(iso_2))
    if (!country) throw new Error("No unassigned country for isolated Jibimo browser fixture")
    const taxCountryCode = country.iso_2

    const { result: [taxRegion] } = await createRegionsWorkflow(container).run({
      input: {
        regions: [{
          name: `Jibimo Browser Tax ${suffix}`,
          currency_code: "irr",
          automatic_taxes: true,
          countries: [taxCountryCode],
        }],
      },
    })
    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: taxRegion.id },
        update: { payment_providers: [JIBIMO_PAYMENT_PROVIDER_ID], automatic_taxes: true },
      },
    })

    const taxModule = container.resolve(Modules.TAX)
    const [taxProvider] = await taxModule.listTaxProviders({ is_enabled: true })
    if (!taxProvider) throw new Error("No enabled tax provider found")
    const { result: [createdTaxRegion] } = await createTaxRegionsWorkflow(container).run({
      input: [{ country_code: taxCountryCode, provider_id: taxProvider.id }],
    })
    await createTaxRatesWorkflow(container).run({
      input: [{
        tax_region_id: createdTaxRegion.id,
        name: `VAT Browser ${suffix}`,
        code: `VATB_${suffix.slice(0, 8)}`,
        rate: 10,
        is_default: true,
      }],
    })

    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const [defaultProfile] = await fulfillment.listShippingProfiles({ type: "default" }, { take: 1 })
    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Jibimo Browser loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({ name: `Jibimo Browser set ${suffix}`, type: "shipping" })
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    const { result: [zone] } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [{
          name: `Jibimo Browser zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: taxCountryCode }],
        }],
      },
    })
    const { result: [taxFreeShippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "ارسال رایگان",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: defaultProfile.id,
        provider_id: "manual_manual",
        type: { label: "Free", description: "Free", code: `free-browser-tax-${suffix}` },
        prices: [{ region_id: taxRegion.id, amount: 0 }],
        rules: [],
      }],
    })

    const customer = await container.resolve(Modules.CUSTOMER).createCustomers({
      email: `jibimo-browser-${suffix}@example.test`,
      has_account: true,
    })
    await container.resolve(Modules.CUSTOMER).createCustomerAddresses({
      customer_id: customer.id,
      first_name: "خریدار",
      last_name: "جیبیمو",
      city: "تهران",
      province: "تهران",
      address_1: "خیابان ولیعصر، پلاک ۱۰",
      country_code: taxCountryCode,
      postal_code: "1234567890",
      phone: "09120000000",
      is_default_shipping: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `jb-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "20m" },
    )

    const { result: [prod] } = await createProductsWorkflow(container).run({
      input: {
        products: [{
          title: `کالای مالیات‌دار جیبیمو ${suffix.slice(0, 6)}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "نوع", values: ["عادی"] }],
          variants: [{
            title: "عادی",
            sku: `jib-browser-${suffix}`,
            manage_inventory: false,
            options: { نوع: "عادی" },
            prices: [{ amount: 100_000, currency_code: "irr" }],
          }],
        }],
      },
    })

    const promoCode = `JIBB20_${suffix.slice(0, 6).toUpperCase()}`
    await createPromotionsWorkflow(container).run({
      input: {
        promotionsData: [{
          code: promoCode,
          type: "standard",
          status: "active",
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 20,
            currency_code: "irr",
          },
        }],
      },
    })

    const storePost = (apiPath: string, body: unknown) =>
      fetch(`${app.baseUrl}${apiPath}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-publishable-api-key": publishableKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

    const adminPost = (apiPath: string, body: unknown) =>
      fetch(`${app.baseUrl}${apiPath}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(body),
      })

    const cart = (await (await storePost("/store/carts", {
      region_id: taxRegion.id,
      sales_channel_id: salesChannelId,
      email: customer.email,
      shipping_address: { address_1: "خیابان ولیعصر، پلاک ۱۰", city: "تهران", country_code: taxCountryCode },
    })).json()).cart

    expect((await storePost(`/store/carts/${cart.id}/line-items`, { variant_id: prod.variants[0].id, quantity: 2 })).status).toBe(200)
    expect((await storePost(`/store/carts/${cart.id}/shipping-methods`, { option_id: taxFreeShippingOption.id })).status).toBe(200)
    expect((await storePost(`/store/carts/${cart.id}/promotions`, { promo_codes: [promoCode] })).status).toBe(200)

    const probe = createServer()
    await new Promise<void>((resolve, reject) => {
      probe.once("error", reject)
      probe.listen(0, "127.0.0.1", resolve)
    })
    const address = probe.address()
    if (!address || typeof address === "string") throw new Error("No ephemeral port")
    await new Promise<void>((resolve) => probe.close(() => resolve()))

    const storefrontOrigin = `http://127.0.0.1:${address.port}`
    const oldStorefrontOrigin = process.env.STOREFRONT_PUBLIC_ORIGIN
    process.env.STOREFRONT_PUBLIC_ORIGIN = storefrontOrigin

    const storefrontProc = spawn(
      "pnpm",
      ["--dir", "../storefront", "exec", "next", "dev", "-p", String(address.port), "-H", "127.0.0.1"],
      {
        detached: true,
        stdio: "ignore",
        env: {
          ...process.env,
          NODE_ENV: "development",
          MEDUSA_INTERNAL_URL: app.baseUrl,
          STRAPI_INTERNAL_URL: app.baseUrl,
          STRAPI_API_TOKEN: "",
          NEXT_PUBLIC_BASE_URL: storefrontOrigin,
          NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: publishableKey,
          NEXT_PUBLIC_PAYMENT_PROVIDER_MODE: "mock",
        },
      },
    )

    let browser: any
    let context: any
    try {
      for (let attempt = 0; ; attempt++) {
        if (storefrontProc.exitCode !== null || attempt > 60) {
          throw new Error("Fixture Storefront did not start in time")
        }
        try {
          const res = await fetch(`${storefrontOrigin}/cart`, { signal: AbortSignal.timeout(2_000) })
          if (res.ok) break
        } catch {
          await wait(250)
        }
      }

      const { chromium } = require(storefrontBrowser!)
      browser = await chromium.launch({ channel: "chrome" })
      context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      await context.route("**/*", (route: any) => {
        const reqOrigin = new URL(route.request().url()).origin
        if (reqOrigin === storefrontOrigin || reqOrigin === app.baseUrl) {
          return route.continue()
        }
        return route.abort()
      })
      await context.addCookies([
        { name: "_medusa_jwt", value: token, url: storefrontOrigin },
        { name: "_medusa_cart_id", value: cart.id, url: storefrontOrigin },
      ])
      const page = await context.newPage()

      await page.goto(`${storefrontOrigin}/account/checkout`, { waitUntil: "domcontentloaded" })
      await page.getByRole("button", { name: "ادامه به بازبینی سفارش" }).click()

      const onlineMethod = page.getByRole("button", { name: /پرداخت آنلاین/ })
      await onlineMethod.waitFor({ timeout: 20_000 })
      expect(await onlineMethod.getAttribute("aria-pressed")).toBe("true")

      const payButton = page.getByRole("button", { name: "پرداخت و ثبت سفارش" })
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )

      // Initial pre-tax amounts: qty 2 * 100,000 = 200,000; 20% promo -> 160,000 (unit 80,000); 10% VAT -> 176,000
      await page.locator('[data-testid="product-unit-original-price"]').getByText(formatToman(100_000)).waitFor()
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(80_000)).waitFor()
      await page.locator('[data-testid="product-original-price"]').getByText(formatToman(200_000)).waitFor()
      await page.locator('[data-testid="product-price"]').getByText(formatToman(160_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(176_000)).waitFor()

      // Change catalog price after review: 100,000 -> 150,000 IRR
      // Refreshed pre-tax: orig unit 150k, unit 120k, orig line 300k, line 240k, 10% VAT 24k -> 264,000 total
      jibimoSessionAudit = { cartId: cart.id, calls: [] }
      expect((await adminPost(`/admin/products/${prod.id}/variants/${prod.variants[0].id}`, {
        prices: [{ amount: 150_000, currency_code: "irr" }],
      })).status).toBe(200)

      // 1st click: 409 conflict, refreshed pre-tax amounts + Persian notice, zero payment sessions
      await payButton.click()
      const notice = page.locator('[role="alert"]').filter({ hasText: "تغییر قیمت سبد خرید" })
      await notice.waitFor({ timeout: 20_000 })
      await notice.getByText(formatToman(176_000)).waitFor()
      await notice.getByText(formatToman(264_000)).waitFor()
      await page.locator('[data-testid="product-unit-original-price"]').getByText(formatToman(150_000)).waitFor()
      await page.locator('[data-testid="product-unit-price"]').getByText(formatToman(120_000)).waitFor()
      await page.locator('[data-testid="product-original-price"]').getByText(formatToman(300_000)).waitFor()
      await page.locator('[data-testid="product-price"]').getByText(formatToman(240_000)).waitFor()
      await page.locator('[data-testid="cart-total"]').getByText(formatToman(264_000)).waitFor()
      expect(new URL(page.url()).pathname).toBe("/account/checkout")

      expect(jibimoSessionAudit.calls).toHaveLength(1)
      expect(jibimoSessionAudit.calls[0]).toMatchObject({
        status: 409,
        code: "cart_price_changed",
      })
      const displayedRevision = jibimoSessionAudit.calls[0].returnedRevision
      expect(displayedRevision).toMatch(/^cqv1_/)

      const paymentModule = container.resolve(Modules.PAYMENT)
      const pcAfter409 = await paymentModule.retrievePaymentCollection(
        jibimoSessionAudit.calls[0].paymentCollectionId,
        { relations: ["payment_sessions"] },
      )
      expect(pcAfter409.payment_sessions).toHaveLength(0)

      // Check RTL & overflow on desktop 1280x900 and mobile 390x844
      for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(vp)
        const layout = await page.evaluate(() => ({
          dir: document.documentElement.dir || getComputedStyle(document.documentElement).direction,
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        }))
        expect(layout).toEqual({ dir: "rtl", overflow: false })
      }
      await page.setViewportSize({ width: 1280, height: 900 })

      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((el) =>
            el.textContent?.includes("پرداخت و ثبت سفارش"),
          ) as HTMLButtonElement | undefined
          return Boolean(btn && !btn.disabled)
        },
        undefined,
        { timeout: 20_000 },
      )

      // 2nd explicit click: submits displayed revision and creates exactly 1 mock session
      await payButton.click()
      await page.waitForURL(/\/payment\/gateways\/jibimo\/mock\?trx=/, { timeout: 20_000 })

      expect(jibimoSessionAudit.calls).toHaveLength(2)
      expect(jibimoSessionAudit.calls[1]).toMatchObject({
        status: 200,
        submittedRevision: displayedRevision,
      })
      const pcAfterConfirm = await paymentModule.retrievePaymentCollection(
        jibimoSessionAudit.calls[1].paymentCollectionId,
        { relations: ["payment_sessions"] },
      )
      expect(pcAfterConfirm.payment_sessions).toHaveLength(1)
      expect(pcAfterConfirm.payment_sessions![0].provider_id).toBe(JIBIMO_PAYMENT_PROVIDER_ID)
      expect(Number(pcAfterConfirm.payment_sessions![0].amount)).toBe(264_000)
    } finally {
      jibimoSessionAudit = undefined
      await context?.close().catch(() => undefined)
      await browser?.close().catch(() => undefined)
      if (oldStorefrontOrigin === undefined) delete process.env.STOREFRONT_PUBLIC_ORIGIN
      else process.env.STOREFRONT_PUBLIC_ORIGIN = oldStorefrontOrigin
      if (storefrontProc?.pid) {
        try {
          process.kill(-storefrontProc.pid, "SIGTERM")
        } catch {
          // Process already exited.
        }
        await execFileAsync("pkill", ["-P", String(storefrontProc.pid)]).catch(() => undefined)
      }
    }
  })
})

/// <reference types="jest" />

import { ModulesSdkUtils } from "@medusajs/framework/utils"

describe("production database driver configuration", () => {
  const disabledJibimo = expect.objectContaining({
    resolve: "./src/modules/payment-jibimo", id: "jibimo",
    options: expect.objectContaining({ mode: "disabled" }),
  })
  const originalNodeEnv = process.env.NODE_ENV
  const originalPaymentProviderMode = process.env.PAYMENT_PROVIDER_MODE
  const originalJibimoProviderMode = process.env.JIBIMO_PROVIDER_MODE
  const originalJibimoMockEnabled = process.env.JIBIMO_MOCK_ENABLED
  const originalDatabaseUrl = process.env.DATABASE_URL
  const originalSepTestProvider = process.env.SEP_TEST_PROVIDER
  const liveSettings = ["SEP_PROVIDER_MODE", "STOREFRONT_PUBLIC_ORIGIN", "SEP_TERMINAL_CODE", "JIBIMO_API_KEY"]
    .map((key) => [key, process.env[key]] as const)

  afterEach(() => {
    jest.resetModules()
    jest.dontMock("@medusajs/framework/utils")

    restoreEnv("NODE_ENV", originalNodeEnv)
    restoreEnv("PAYMENT_PROVIDER_MODE", originalPaymentProviderMode)
    restoreEnv("JIBIMO_PROVIDER_MODE", originalJibimoProviderMode)
    restoreEnv("JIBIMO_MOCK_ENABLED", originalJibimoMockEnabled)
    restoreEnv("DATABASE_URL", originalDatabaseUrl)
    restoreEnv("SEP_TEST_PROVIDER", originalSepTestProvider)
    for (const [key, value] of liveSettings) restoreEnv(key, value)
  })

  it("resolves migration connection options with SSL disabled", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.SEP_PROVIDER_MODE = "disabled"
    process.env.DATABASE_URL =
      "postgres://migration:test@database.invalid:5432/medusa"

    jest.doMock("@medusajs/framework/utils", () => ({
      ...jest.requireActual("@medusajs/framework/utils"),
      loadEnv: jest.fn(),
    }))

    const config = require("../../medusa-config")
    const migrationDatabase = ModulesSdkUtils.loadDatabaseConfig(
      "medusa",
      {
        database: {
          clientUrl: config.projectConfig.databaseUrl,
          driverOptions: config.projectConfig.databaseDriverOptions,
        },
      },
      true
    )

    expect(migrationDatabase.driverOptions).toEqual(
      expect.objectContaining({
        connection: expect.objectContaining({ ssl: false }),
      })
    )
  })

  it("rejects mock checkout configuration in production while allowing disabled mode", () => {
    jest.doMock("@medusajs/framework/utils", () => ({
      ...jest.requireActual("@medusajs/framework/utils"),
      loadEnv: jest.fn(),
    }))
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    process.env.SEP_PROVIDER_MODE = "disabled"
    expect(() => require("../../medusa-config")).toThrow(
      "PAYMENT_PROVIDER_MODE=mock is not allowed in production"
    )

    jest.resetModules()
    jest.doMock("@medusajs/framework/utils", () => ({
      ...jest.requireActual("@medusajs/framework/utils"),
      loadEnv: jest.fn(),
    }))
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.JIBIMO_PROVIDER_MODE = "mock"
    expect(() => require("../../medusa-config")).not.toThrow()

    jest.resetModules()
    jest.doMock("@medusajs/framework/utils", () => ({
      ...jest.requireActual("@medusajs/framework/utils"),
      loadEnv: jest.fn(),
    }))
    delete process.env.PAYMENT_PROVIDER_MODE
    process.env.JIBIMO_PROVIDER_MODE = "mock"
    expect(() => require("../../medusa-config")).toThrow(
      "PAYMENT_PROVIDER_MODE=mock is not allowed in production"
    )
  })

  it("registers the SEP proof provider only in test mode", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.SEP_PROVIDER_MODE = "disabled"
    process.env.SEP_TEST_PROVIDER = "true"
    let config = require("../../medusa-config")
    expect(config.modules.payment.options.providers).toEqual([disabledJibimo])

    jest.resetModules()
    process.env.NODE_ENV = "test"
    config = require("../../medusa-config")
    expect(config.modules.payment.options.providers).toEqual([
      { resolve: "./src/modules/payment-sep", id: "sep" },
      disabledJibimo,
    ])
  })
  it("validates settings for real SEP registration and isolates fixture startup from them", () => {
    jest.doMock("@medusajs/framework/utils", () => ({
      ...jest.requireActual("@medusajs/framework/utils"),
      loadEnv: jest.fn(),
    }))
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.SEP_PROVIDER_MODE = "real"
    process.env.STOREFRONT_PUBLIC_ORIGIN = "https://example.invalid"
    process.env.SEP_TERMINAL_CODE = "123456"
    process.env.JIBIMO_API_KEY = ""
    expect(() => require("../../medusa-config")).toThrow("Invalid JIBIMO_API_KEY")

    jest.resetModules()
    process.env.JIBIMO_API_KEY = "synthetic-config-key"
    expect(require("../../medusa-config").modules.payment.options.providers).toEqual([
      { resolve: "./src/modules/payment-sep", id: "sep" },
      disabledJibimo,
    ])

    jest.resetModules()
    process.env.STOREFRONT_PUBLIC_ORIGIN = "http://localhost:8000"
    expect(() => require("../../medusa-config")).toThrow("Invalid STOREFRONT_PUBLIC_ORIGIN")

    jest.resetModules()
    process.env.NODE_ENV = "development"
    process.env.STOREFRONT_PUBLIC_ORIGIN = "http://example.invalid"
    expect(() => require("../../medusa-config")).toThrow("Invalid STOREFRONT_PUBLIC_ORIGIN")

    jest.resetModules()
    process.env.STOREFRONT_PUBLIC_ORIGIN = "http://localhost:8000"
    expect(require("../../medusa-config").modules.payment.options.providers).toEqual([
      { resolve: "./src/modules/payment-sep", id: "sep" },
      disabledJibimo,
    ])
    expect(require("../modules/payment-sep/jibimo-client").liveSepConfig().returnUrl)
      .toBe("http://localhost:8000/api/commerce/payment/gateways/sep/callback")
    expect(require("../modules/payment-sep/jibimo-client").liveSepWalletTopUpConfig().returnUrl)
      .toBe("http://localhost:8000/api/commerce/payment/wallet/sep/callback")

    jest.resetModules()
    process.env.NODE_ENV = "test"
    process.env.SEP_TEST_PROVIDER = "true"
    process.env.STOREFRONT_PUBLIC_ORIGIN = ""
    process.env.SEP_TERMINAL_CODE = ""
    process.env.JIBIMO_API_KEY = ""
    expect(require("../../medusa-config").modules.payment.options.providers).toEqual([
      { resolve: "./src/modules/payment-sep", id: "sep" },
      disabledJibimo,
    ])
  })

  it("enables Medusa RBAC feature flag and module", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.SEP_PROVIDER_MODE = "disabled"

    jest.doMock("@medusajs/framework/utils", () => ({
      ...jest.requireActual("@medusajs/framework/utils"),
      loadEnv: jest.fn(),
    }))

    const config = require("../../medusa-config")
    expect(config.featureFlags).toEqual(expect.objectContaining({ rbac: true }))
    expect(config.modules.rbac).toEqual(
      expect.objectContaining({
        resolve: "@medusajs/medusa/rbac",
      }),
    )
    expect(config.modules.rbac.disable).toBeFalsy()
  })

})

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name]
    return
  }

  process.env[name] = value
}

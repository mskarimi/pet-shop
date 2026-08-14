/// <reference types="jest" />

import { ModulesSdkUtils } from "@medusajs/framework/utils"

describe("production database driver configuration", () => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalPaymentProviderMode = process.env.PAYMENT_PROVIDER_MODE
  const originalDatabaseUrl = process.env.DATABASE_URL

  afterEach(() => {
    jest.resetModules()
    jest.dontMock("@medusajs/framework/utils")

    restoreEnv("NODE_ENV", originalNodeEnv)
    restoreEnv("PAYMENT_PROVIDER_MODE", originalPaymentProviderMode)
    restoreEnv("DATABASE_URL", originalDatabaseUrl)
  })

  it("resolves migration connection options with SSL disabled", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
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
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    expect(() => require("../../medusa-config")).toThrow(
      "PAYMENT_PROVIDER_MODE=mock is not allowed in production"
    )

    jest.resetModules()
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    expect(() => require("../../medusa-config")).not.toThrow()
  })
})

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name]
    return
  }

  process.env[name] = value
}

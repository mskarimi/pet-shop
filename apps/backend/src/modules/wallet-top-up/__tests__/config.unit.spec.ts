import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import {
  sepCheckoutAmountBounds,
  sepCheckoutApiAmountBounds,
} from "../../payment-sep/amount-policy"
import {
  isWalletTopUpSepAdmissionOpen,
  isWalletAdjustmentOperator,
  walletTopUpMethods,
  walletTopUpSepBounds,
  walletTopUpSepRateLimit,
} from "../config"
import { projectStoreWalletTopUp } from "../projection"

describe("wallet top-up SEP config and projection", () => {
  const keys = [
    "NODE_ENV",
    "SEP_TEST_PROVIDER",
    "SEP_PROVIDER_MODE",
    "PAYMENT_PROVIDER_MODE",
    "JIBIMO_MOCK_ENABLED",
    "WALLET_TOP_UP_SEP_LIVE_ADMISSION",
    "WALLET_TOP_UP_SEP_ADMISSION_PAUSED",
    "WALLET_TOP_UP_SEP_MIN_AMOUNT",
    "WALLET_TOP_UP_SEP_MAX_AMOUNT",
    "WALLET_TOP_UP_SEP_RATE_LIMIT_MAX",
    "WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS",
    "WALLET_ADJUSTMENT_OPERATOR_IDS",
    "SEP_EVIDENCE_OPERATOR_IDS",
  ] as const
  const saved = new Map(keys.map((key) => [key, process.env[key]]))

  afterEach(() => {
    for (const key of keys) {
      const val = saved.get(key)
      if (val === undefined) delete process.env[key]
      else process.env[key] = val
    }
  })

  it("enforces bounded Rial limits and production mock denial", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER_MODE = "disabled"
    process.env.SEP_PROVIDER_MODE = "real"
    process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = "500"
    process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = "500000"
    process.env.WALLET_TOP_UP_SEP_LIVE_ADMISSION = "false"

    expect(walletTopUpSepBounds()).toEqual({ minAmount: 10_000, maxAmount: 500_000 })
    expect(isWalletTopUpSepAdmissionOpen()).toBe(false)
    process.env.WALLET_TOP_UP_SEP_LIVE_ADMISSION = "true"
    expect(isWalletTopUpSepAdmissionOpen()).toBe(true)

    const methods = walletTopUpMethods()
    expect(methods.mock.enabled).toBe(false)
    expect(methods.sep).toEqual({
      enabled: true,
      eligible: true,
      min_amount: 10_000,
      max_amount: 500_000,
    })

    process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = "true"
    expect(isWalletTopUpSepAdmissionOpen()).toBe(false)
  })

  it("yields the same shared bounds for unset, blank, and explicit default wallet settings, and keeps checkout bounds isolated from wallet narrowing", () => {
    const expectedBounds = { minAmount: 10_000, maxAmount: 1_000_000_000 }
    const expectedApiBounds = { min_amount: 10_000, max_amount: 1_000_000_000 }

    delete process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT
    delete process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT
    expect(walletTopUpSepBounds()).toEqual(expectedBounds)
    expect(walletTopUpMethods().sep).toMatchObject(expectedApiBounds)

    process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = ""
    process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = "   "
    expect(walletTopUpSepBounds()).toEqual(expectedBounds)
    expect(walletTopUpMethods().sep).toMatchObject(expectedApiBounds)

    process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = "10000"
    process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = "1000000000"
    expect(walletTopUpSepBounds()).toEqual(expectedBounds)
    expect(walletTopUpMethods().sep).toMatchObject(expectedApiBounds)

    process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = "50000"
    process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = "250000"
    expect(walletTopUpSepBounds()).toEqual({ minAmount: 50_000, maxAmount: 250_000 })
    expect(sepCheckoutAmountBounds()).toEqual(expectedBounds)
    expect(sepCheckoutApiAmountBounds()).toEqual(expectedApiBounds)
  })

  it("separates wallet adjustment operators from SEP shipment/evidence operators", () => {
    process.env.SEP_EVIDENCE_OPERATOR_IDS = "usr_shipment"
    process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = "usr_finance"
    expect(isWalletAdjustmentOperator("usr_shipment")).toBe(false)
    expect(isWalletAdjustmentOperator("usr_finance")).toBe(true)
    expect(isWalletAdjustmentOperator(null)).toBe(false)
  })

  it("projects only allowlisted customer fields and strips gateway secrets", () => {
    const projected = projectStoreWalletTopUp({
      id: "wtu_1",
      customer_id: "cus_1",
      amount: 100_000,
      currency_code: "irr",
      gateway: "sep",
      status: "pending",
      payment_reference: "wtu_ref_1",
      gateway_transaction_id: "sepfx_1",
      bank_tracking_code: null,
      store_credit_account_id: null,
      store_credit_transaction_id: null,
      failure_reason: null,
      processed_at: null,
      gateway_link: "https://secret.example/pay",
      verification_metadata: { raw: true },
      gateway_evidence: { internal: true },
      issuance_claim_token: "secret-claim",
    } as unknown as Parameters<typeof projectStoreWalletTopUp>[0])

    expect(projected).not.toHaveProperty("gateway_link")
    expect(projected).not.toHaveProperty("verification_metadata")
    expect(projected).not.toHaveProperty("gateway_evidence")
    expect(projected).not.toHaveProperty("issuance_claim_token")
    expect(projected).toMatchObject({
      id: "wtu_1",
      amount: 100_000,
      gateway: "sep",
      gateway_transaction_id: "sepfx_1",
    })
  })

  it("delivers synthetic runtime-env operator and limit overrides through backend Compose env mapping", () => {
    const repoRoot = resolve(__dirname, "../../../../../..")
    const runtimeEnvScript = join(repoRoot, "scripts/deploy/application/runtime-env.mjs")
    const dir = mkdtempSync(join(tmpdir(), "wtu-sep-env-"))

    try {
      const envFile = join(dir, "synth.env")
      writeFileSync(
        envFile,
        [
          "APPLICATION_VPS_PUBLIC_HOST=app.example.test",
          "APPLICATION_VPS_SSH_USER=deploy",
          "APPLICATION_VPS_SSH_PORT=22",
          "APPLICATION_VPS_PRIVATE_IP=10.10.0.10",
          "INFRASTRUCTURE_VPS_PRIVATE_IP=10.0.0.215",
          "REDIS_PASSWORD=0123456789abcdef0123456789abcdef",
          "MAIN_DOMAIN=shop.example.test",
          "MEDUSA_PANEL_DOMAIN=panel.example.test",
          "STRAPI_PANEL_DOMAIN=cms.example.test",
          "MEDUSA_DATABASE_URL=postgresql://pet-shop-backend:secret@10.0.0.215:5432/pet-shop-backend",
          "STRAPI_DATABASE_URL=postgresql://pet-shop-strapi:secret@10.0.0.215:5432/pet-shop-strapi",
          "MINIO_MEDUSA_ACCESS_KEY=medusa-key",
          "MINIO_MEDUSA_SECRET_KEY=medusa-secret",
          "MINIO_STRAPI_ACCESS_KEY=strapi-key",
          "MINIO_STRAPI_SECRET_KEY=strapi-secret",
          "MINIO_MEDUSA_BUCKET=pet-shop-medusa",
          "MINIO_STRAPI_BUCKET=pet-shop-strapi",
          "MEDUSA_JWT_SECRET=jwt-secret-synth",
          "MEDUSA_COOKIE_SECRET=cookie-secret-synth",
          "OTP_HASH_SECRET=otp-secret-synth",
          "SMS_PROVIDER=kavenegar",
          "KAVENEGAR_API_KEY=kavenegar-synth",
          "KAVENEGAR_OTP_TEMPLATE=pawslandotp",
          "STRAPI_REVALIDATE_SECRET=reval-synth",
          "STRAPI_VIEW_INCREMENT_SECRET=view-synth",
          "STRAPI_APP_KEYS=k1,k2",
          "STRAPI_API_TOKEN_SALT=salt1",
          "STRAPI_ADMIN_JWT_SECRET=jwt1",
          "STRAPI_TRANSFER_TOKEN_SALT=salt2",
          "STRAPI_JWT_SECRET=jwt2",
          "STRAPI_ENCRYPTION_KEY=enc1",
          "SEP_PROVIDER_MODE=real",
          "JIBIMO_API_KEY=synth-jibimo-key",
          "SEP_TERMINAL_CODE=123456",
          "WALLET_TOP_UP_SEP_LIVE_ADMISSION=true",
          "WALLET_TOP_UP_SEP_ADMISSION_PAUSED=false",
          "WALLET_ADJUSTMENT_OPERATOR_IDS=usr_synth_finance",
          "WALLET_TOP_UP_SEP_MIN_AMOUNT=50000",
          "WALLET_TOP_UP_SEP_MAX_AMOUNT=2500000",
          "WALLET_TOP_UP_SEP_RATE_LIMIT_MAX=4",
          "WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS=120000",
        ].join("\n"),
        "utf8",
      )

      const rendered = execFileSync(process.execPath, [runtimeEnvScript, "--render", envFile], {
        encoding: "utf8",
      })
      const renderedEnv = new Map<string, string>()
      for (const line of rendered.split(/\r?\n/)) {
        const idx = line.indexOf("=")
        if (idx <= 0) continue
        const key = line.slice(0, idx)
        const raw = line.slice(idx + 1)
        const unquoted =
          raw.startsWith("'") && raw.endsWith("'")
            ? raw.slice(1, -1).replaceAll("'\\''", "'")
            : raw
        renderedEnv.set(key, unquoted)
      }

      process.env.NODE_ENV = "production"
      process.env.SEP_TEST_PROVIDER = "false"
      process.env.SEP_PROVIDER_MODE = renderedEnv.get("SEP_PROVIDER_MODE")
      process.env.PAYMENT_PROVIDER_MODE = renderedEnv.get("PAYMENT_PROVIDER_MODE")
      process.env.WALLET_TOP_UP_SEP_LIVE_ADMISSION = renderedEnv.get("WALLET_TOP_UP_SEP_LIVE_ADMISSION")
      process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = renderedEnv.get("WALLET_TOP_UP_SEP_ADMISSION_PAUSED")
      process.env.WALLET_ADJUSTMENT_OPERATOR_IDS = renderedEnv.get("WALLET_ADJUSTMENT_OPERATOR_IDS")
      process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = renderedEnv.get("WALLET_TOP_UP_SEP_MIN_AMOUNT")
      process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = renderedEnv.get("WALLET_TOP_UP_SEP_MAX_AMOUNT")
      process.env.WALLET_TOP_UP_SEP_RATE_LIMIT_MAX = renderedEnv.get("WALLET_TOP_UP_SEP_RATE_LIMIT_MAX")
      process.env.WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS = renderedEnv.get("WALLET_TOP_UP_SEP_RATE_LIMIT_WINDOW_MS")

      expect(isWalletAdjustmentOperator("usr_synth_finance")).toBe(true)
      expect(isWalletAdjustmentOperator("usr_other")).toBe(false)
      expect(walletTopUpSepBounds()).toEqual({ minAmount: 50_000, maxAmount: 2_500_000 })
      expect(walletTopUpSepRateLimit()).toEqual({ maxRequests: 4, windowMs: 120_000 })
      expect(isWalletTopUpSepAdmissionOpen()).toBe(true)
      expect(walletTopUpMethods().sep).toEqual({
        enabled: true,
        eligible: true,
        min_amount: 50_000,
        max_amount: 2_500_000,
      })

      process.env.WALLET_TOP_UP_SEP_ADMISSION_PAUSED = "true"
      expect(isWalletTopUpSepAdmissionOpen()).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

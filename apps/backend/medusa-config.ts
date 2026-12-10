import { loadEnv, defineConfig, Modules } from '@medusajs/framework/utils'

import { liveSepConfig, liveSepEnabled } from "./src/modules/payment-sep/jibimo-client"

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

const sepTestProvider = process.env.NODE_ENV === "test" && process.env.SEP_TEST_PROVIDER === "true"
const sepLiveProvider = liveSepEnabled()
if (sepLiveProvider) liveSepConfig()
const sepProvider = sepTestProvider || sepLiveProvider
const paymentProviderMode = process.env.PAYMENT_PROVIDER_MODE || process.env.JIBIMO_PROVIDER_MODE || "mock"
if ((process.env.NODE_ENV || "development") === "production" && paymentProviderMode === "mock") {
  throw new Error("PAYMENT_PROVIDER_MODE=mock is not allowed in production")
}

module.exports = defineConfig({
  plugins: [
    {
      // Enables Loyalty (gift cards) and Store Credit (wallet) features.
      resolve: "@medusajs/loyalty-plugin",
      options: {},
    },
  ],
  modules: [
    // Self-hosted defineConfig otherwise selects local Event/Workflow modules.
    // Keep Redis limited to Medusa sessions, events, and workflows; caching is
    // deliberately not promoted to Redis on this constrained topology.
    {
      // Use Medusa's registered module path so it resolves to the canonical
      // event_bus service key instead of an unkeyed standalone package.
      resolve: "@medusajs/medusa/event-bus-redis",
      options: {
        redisUrl: process.env.REDIS_URL,
        workerOptions: {
          concurrency: 1,
        },
      },
    },
    {
      // Likewise, this registered path replaces the default in-memory
      // workflow engine under Medusa's canonical workflows service key.
      resolve: "@medusajs/medusa/workflow-engine-redis",
      options: {
        redis: {
          url: process.env.REDIS_URL,
        },
      },
    },
    // Keep locking on PostgreSQL advisory locks to avoid additional Redis
    // locking load on the constrained Infrastructure VPS.
    {
      resolve: "@medusajs/medusa/locking",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/locking-postgres",
            id: "locking-postgres",
            is_default: true,
          },
        ],
      },
    },
    {
      resolve: "@medusajs/medusa/file",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/file-s3",
            id: "minio",
            options: {
              file_url: process.env.MINIO_FILE_URL,
              access_key_id: process.env.MINIO_ACCESS_KEY,
              secret_access_key: process.env.MINIO_SECRET_KEY,
              region: process.env.MINIO_REGION,
              bucket: process.env.MINIO_BUCKET,
              endpoint: process.env.MINIO_ENDPOINT,
              additional_client_config: {
                forcePathStyle: true,
              },
            },
          },
        ],
      },
    },
    {
      resolve: "./src/modules/otp-auth",
      dependencies: [Modules.AUTH, Modules.CUSTOMER, Modules.LOCKING],
    },
    {
      resolve: "./src/modules/payment-result",
    },
    {
      resolve: "./src/modules/checkout-admission",
    },
    {
      resolve: "./src/modules/location",
    },
    {
      resolve: "./src/modules/order-cancellation",
    },
    {
      resolve: "./src/modules/wallet-top-up",
    },
    {
      resolve: "@medusajs/medusa/payment",
      ...(sepProvider ? { dependencies: ["checkoutAdmission"] } : {}),
      options: {
        providers: [
          ...(sepProvider ? [{ resolve: "./src/modules/payment-sep", id: "sep" }] : []),
          // Medusa still resolves this provider to delete persisted payment sessions.
          {
            resolve: "./src/modules/payment-jibimo",
            id: "jibimo",
            options: {
              mode: paymentProviderMode,
              mockEnabled: process.env.JIBIMO_MOCK_ENABLED !== "false",
              backendPublicUrl: process.env.BACKEND_PUBLIC_URL || "http://localhost:9000",
              redirectMethod: process.env.JIBIMO_REDIRECT_METHOD || "GET",
            },
          },
        ],
      },
    },
  ],
  ...(sepTestProvider ? { admin: { disable: true } } : {}),
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    databaseDriverOptions: {
      connection: {
        ssl: false,
      },
    },
    redisUrl: process.env.REDIS_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    }
  }
})

import { loadEnv, defineConfig, Modules } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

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
      dependencies: [Modules.AUTH, Modules.CUSTOMER],
    },
    {
      resolve: "./src/modules/payment-result",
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
      options: {
        providers: paymentProviderMode === "disabled" ? [] : [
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
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    databaseDriverOptions: {
      connection: {
        ssl: false,
      },
    },
    // Redis is deliberately not provisioned on the current two-VPS topology.
    // Leave the Medusa cache/event adapter unconfigured until a managed Redis
    // service is explicitly introduced; do not substitute an in-memory server.
    redisUrl: process.env.REDIS_URL || undefined,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    }
  }
})

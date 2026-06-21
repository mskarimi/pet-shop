import { loadEnv, defineConfig, Modules } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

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
      resolve: "./src/modules/otp-auth",
      dependencies: [Modules.AUTH, Modules.CUSTOMER],
    },
  ],
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    }
  }
})

// env.d.ts
declare namespace NodeJS {
  interface ProcessEnv {
    NEXT_PUBLIC_MEDUSA_BACKEND_URL: string
    NEXT_PUBLIC_BASE_URL: string
    NEXT_PUBLIC_STRIPE_KEY?: string
    MEDUSA_CLOUD_S3_HOSTNAME?: string
    MEDUSA_CLOUD_S3_PATHNAME?: string
  }
}

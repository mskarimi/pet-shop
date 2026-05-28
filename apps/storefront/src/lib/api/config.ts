const getRequiredEnv = (key: string) => {
  const value = process.env[key]

  if (!value) {
    throw new Error(`${key} is required`)
  }

  return value
}

export const MEDUSA_BACKEND_URL = getRequiredEnv(
  "NEXT_PUBLIC_MEDUSA_BACKEND_URL",
)
export const API_TIMEOUT_MS = 10_000
export const MEDUSA_LOCALE = "fa"
export const MEDUSA_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY

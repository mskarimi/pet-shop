import { getCommerceBaseUrl } from "@lib/routing/urls"

export const MEDUSA_BACKEND_URL = getCommerceBaseUrl()
export const API_TIMEOUT_MS = 10_000
export const MEDUSA_LOCALE = "fa"
export const MEDUSA_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY

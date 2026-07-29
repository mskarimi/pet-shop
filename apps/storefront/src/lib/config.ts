import "server-only"

import Medusa, { FetchArgs, FetchInput } from "@medusajs/js-sdk"

import {
  MEDUSA_BACKEND_URL,
  MEDUSA_LOCALE,
  MEDUSA_PUBLISHABLE_KEY,
} from "@lib/api"

export const sdk = new Medusa({
  baseUrl: MEDUSA_BACKEND_URL,
  debug: process.env.NODE_ENV === "development",
  publishableKey: MEDUSA_PUBLISHABLE_KEY,
})

const originalFetch = sdk.client.fetch.bind(sdk.client)

sdk.client.fetch = async <T>(
  input: FetchInput,
  init?: FetchArgs,
): Promise<T> => {
  const headers = init?.headers ?? {}

  const newHeaders = {
    "x-medusa-locale": MEDUSA_LOCALE,
    ...headers,
  }
  init = {
    ...init,
    headers: newHeaders,
  }
  return originalFetch(input, init)
}

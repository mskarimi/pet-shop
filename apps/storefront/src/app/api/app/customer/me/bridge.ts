import type { HttpTypes } from "@medusajs/types"

import { normalizeApiError } from "@lib/api/errors"
import type { ApiRequestOptions } from "@lib/api/client"

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const

export type CustomerMeBridgeStatus = 200 | 401 | 502 | 503 | 504

export type CustomerMeBridgeBody =
  | { customer: HttpTypes.StoreCustomer }
  | {
      customer: null
      code: "unauthenticated" | "upstream_timeout" | "upstream_unavailable"
    }

export type CustomerMeBridgeResult = {
  status: CustomerMeBridgeStatus
  body: CustomerMeBridgeBody
  headers: typeof PRIVATE_NO_STORE_HEADERS
}

type ResolveCustomerMeBridgeParams = {
  getHeaders: () => Promise<Record<string, string>>
  retrieveMe: (
    params?: HttpTypes.FindParams,
    config?: ApiRequestOptions,
  ) => Promise<{ customer: HttpTypes.StoreCustomer }>
}

const isTimeoutApiError = (status?: number, code?: string) =>
  status === 408 ||
  status === 504 ||
  code === "ECONNABORTED" ||
  code === "ETIMEDOUT"

/**
 * Resolves the customer bridge payload and HTTP status while keeping
 * unauthenticated rejections distinct from upstream/network failures.
 */
export const resolveCustomerMeBridge = async ({
  getHeaders,
  retrieveMe,
}: ResolveCustomerMeBridgeParams): Promise<CustomerMeBridgeResult> => {
  const headers = await getHeaders()

  if (!headers.authorization) {
    return {
      status: 401,
      body: { customer: null, code: "unauthenticated" },
      headers: PRIVATE_NO_STORE_HEADERS,
    }
  }

  try {
    const response = await retrieveMe({ fields: "*orders" }, { headers })

    return {
      status: 200,
      body: response,
      headers: PRIVATE_NO_STORE_HEADERS,
    }
  } catch (error) {
    const apiError = normalizeApiError(error)

    if (apiError.status === 401) {
      return {
        status: 401,
        body: { customer: null, code: "unauthenticated" },
        headers: PRIVATE_NO_STORE_HEADERS,
      }
    }

    if (isTimeoutApiError(apiError.status, apiError.code)) {
      return {
        status: 504,
        body: { customer: null, code: "upstream_timeout" },
        headers: PRIVATE_NO_STORE_HEADERS,
      }
    }

    if (apiError.status === 503) {
      return {
        status: 503,
        body: { customer: null, code: "upstream_unavailable" },
        headers: PRIVATE_NO_STORE_HEADERS,
      }
    }

    return {
      status: 502,
      body: { customer: null, code: "upstream_unavailable" },
      headers: PRIVATE_NO_STORE_HEADERS,
    }
  }
}

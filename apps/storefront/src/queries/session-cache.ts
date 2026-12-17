import {
  CancelledError,
  isCancelledError,
  type QueryClient,
} from "@tanstack/react-query"

import { ApiError } from "../lib/api/errors"
import { clearAllSepIdempotencyKeys } from "../views/wallet/utils/sep-idempotency"
import { queryKeys, sessionQueryKeyGroups } from "./keys"

const sessionEpochByClient = new WeakMap<QueryClient, number>()
const sessionEpochListenersByClient = new WeakMap<QueryClient, Set<() => void>>()

/**
 * Returns the monotonic session epoch for a QueryClient instance.
 */
export const getSessionCacheEpoch = (queryClient: QueryClient): number =>
  sessionEpochByClient.get(queryClient) ?? 0

/**
 * Checks whether a captured session epoch still matches the active session on the client.
 */
export const isCurrentSessionCacheEpoch = (
  queryClient: QueryClient,
  epoch: number | undefined,
): boolean =>
  typeof epoch === "number" && getSessionCacheEpoch(queryClient) === epoch

/**
 * Advances the session epoch for a QueryClient and notifies subscribed observers.
 */
export const advanceSessionCacheEpoch = (queryClient: QueryClient): number => {
  const nextEpoch = getSessionCacheEpoch(queryClient) + 1
  sessionEpochByClient.set(queryClient, nextEpoch)

  const listeners = sessionEpochListenersByClient.get(queryClient)
  if (listeners) {
    for (const listener of listeners) {
      listener()
    }
  }

  return nextEpoch
}

/**
 * Subscribes to session epoch transitions on a QueryClient.
 */
export const subscribeSessionCacheEpoch = (
  queryClient: QueryClient,
  listener: () => void,
): (() => void) => {
  let listeners = sessionEpochListenersByClient.get(queryClient)
  if (!listeners) {
    listeners = new Set()
    sessionEpochListenersByClient.set(queryClient, listeners)
  }

  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/**
 * Checks that a customer payload represents a resolved, authenticated customer.
 */
export const isAuthenticatedCustomer = <
  TCustomer extends { id?: string | null },
>(
  customer: TCustomer | null | undefined,
): customer is TCustomer =>
  Boolean(customer && typeof customer.id === "string" && customer.id.length > 0)

/**
 * Runs an async query task under the current session epoch and discards stale completions.
 */
export const runWithSessionEpoch = async <TResult>(
  queryClient: QueryClient,
  task: () => Promise<TResult>,
): Promise<TResult> => {
  const capturedEpoch = getSessionCacheEpoch(queryClient)

  try {
    const result = await task()

    if (!isCurrentSessionCacheEpoch(queryClient, capturedEpoch)) {
      throw new CancelledError({ silent: true })
    }

    return result
  } catch (error) {
    if (!isCurrentSessionCacheEpoch(queryClient, capturedEpoch)) {
      throw new CancelledError({ silent: true })
    }

    throw error
  }
}

type FetchCustomerSessionParams<TCustomer extends { id?: string | null }> = {
  queryClient: QueryClient
  retrieveMeFromBridge: () => Promise<
    { customer?: TCustomer | null } | null | undefined
  >
  signal?: AbortSignal
}

/**
 * Fetches the active customer from the same-origin session bridge under the
 * current session epoch, mapping HTTP 401 to null while propagating transient failures.
 */
export const fetchCustomerSessionWithEpoch = async <
  TCustomer extends { id?: string | null },
>({
  queryClient,
  retrieveMeFromBridge,
  signal,
}: FetchCustomerSessionParams<TCustomer>): Promise<TCustomer | null> =>
  runWithSessionEpoch(queryClient, async () => {
    try {
      const response = await retrieveMeFromBridge()

      if (
        response &&
        typeof response === "object" &&
        isAuthenticatedCustomer(response.customer)
      ) {
        return response.customer
      }

      throw new ApiError("Invalid customer session response", {
        code: "invalid_customer_session",
      })
    } catch (error) {
      if (isCancelledError(error) || signal?.aborted) {
        throw error
      }

      if (error instanceof ApiError && error.status === 401) {
        return null
      }

      throw error
    }
  })

/**
 * Invalidates the active session epoch, cancels and removes session queries,
 * resets customer and active cart entries to null, and clears customer SEP keys.
 */
export const clearSessionQueryCache = async (
  queryClient: QueryClient,
): Promise<number> => {
  const nextEpoch = advanceSessionCacheEpoch(queryClient)

  await Promise.all(
    sessionQueryKeyGroups.map((queryKey) =>
      queryClient.cancelQueries({ queryKey }),
    ),
  )

  for (const queryKey of sessionQueryKeyGroups) {
    queryClient.removeQueries({ queryKey })
  }

  queryClient.setQueryData(queryKeys.customers.me, null, { updatedAt: 0 })
  queryClient.setQueryData(queryKeys.carts.current, null, { updatedAt: 0 })
  clearAllSepIdempotencyKeys()

  return nextEpoch
}

export type LogoutOutcome =
  | { status: "signed_out" }
  | { status: "already_signed_out" }

export type LogoutAuthCheckState =
  | "unauthenticated"
  | "authenticated"
  | "inconclusive"

/**
 * Classifies a customer bridge check into authenticated, definitively
 * unauthenticated (HTTP 401), or inconclusive (timeout/5xx/network/malformed).
 */
export const classifyCustomerBridgeAuthState = async (
  retrieveMeFromBridge: () => Promise<
    { customer?: unknown } | null | undefined
  >,
): Promise<LogoutAuthCheckState> => {
  try {
    const response = await retrieveMeFromBridge()

    if (response && typeof response === "object" && response.customer) {
      return "authenticated"
    }

    return "inconclusive"
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return "unauthenticated"
    }

    return "inconclusive"
  }
}

type ExecuteCustomerLogoutParams = {
  queryClient: QueryClient
  signoutFn: () => Promise<void>
  checkAuthState: () => Promise<LogoutAuthCheckState>
}

/**
 * Executes server sign-out and converges client cache only when sign-out succeeds
 * or the auth bridge confirms the session is definitively unauthenticated.
 */
export const executeCustomerLogout = async ({
  queryClient,
  signoutFn,
  checkAuthState,
}: ExecuteCustomerLogoutParams): Promise<LogoutOutcome> => {
  try {
    await signoutFn()
    await clearSessionQueryCache(queryClient)
    return { status: "signed_out" }
  } catch (logoutError) {
    const authState = await checkAuthState().catch(
      () => "inconclusive" as const,
    )

    if (authState === "unauthenticated") {
      await clearSessionQueryCache(queryClient)
      return { status: "already_signed_out" }
    }

    throw logoutError
  }
}

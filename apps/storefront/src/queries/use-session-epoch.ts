"use client"

import { useCallback, useState, useSyncExternalStore } from "react"
import { useQueryClient } from "@tanstack/react-query"

import {
  getSessionCacheEpoch,
  subscribeSessionCacheEpoch,
} from "./session-cache"

const LOGOUT_REDIRECT_TTL_MS = 5_000
let intentionalLogoutRedirectUntil = 0

export const markIntentionalLogoutRedirect = () => {
  intentionalLogoutRedirectUntil = Date.now() + LOGOUT_REDIRECT_TTL_MS
}

export const clearIntentionalLogoutRedirect = () => {
  intentionalLogoutRedirectUntil = 0
}

export const isIntentionalLogoutRedirect = () => {
  if (!intentionalLogoutRedirectUntil) {
    return false
  }

  if (Date.now() > intentionalLogoutRedirectUntil) {
    intentionalLogoutRedirectUntil = 0
    return false
  }

  return true
}

export const useSessionCacheEpoch = () => {
  const queryClient = useQueryClient()

  const subscribe = useCallback(
    (listener: () => void) => subscribeSessionCacheEpoch(queryClient, listener),
    [queryClient],
  )
  const getSnapshot = useCallback(
    () => getSessionCacheEpoch(queryClient),
    [queryClient],
  )

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Binds an entity ID (e.g., payment result or wallet top-up ID) to the session
 * epoch active when it was observed, returning false once the session resets.
 */
export const useIsSessionActiveForId = (id?: string | null) => {
  const currentEpoch = useSessionCacheEpoch()
  const [bound, setBound] = useState<{
    id: string | null | undefined
    epoch: number
  }>(() => ({ id, epoch: currentEpoch }))

  if (bound.id !== id) {
    setBound({ id, epoch: currentEpoch })
    return Boolean(id)
  }

  return Boolean(id) && bound.epoch === currentEpoch
}

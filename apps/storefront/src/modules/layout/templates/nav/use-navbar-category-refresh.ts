"use client"

import { ApiError } from "@lib/api/errors"
import { categoryService } from "@lib/api/services/categories"
import {
  applyNavbarRefreshResponse,
  hasUsableNavbarCategories,
  isValidNavbarCategoryRefreshResponse,
  NAVBAR_REFRESH_RETRY_COOLDOWN_MS,
  type NavbarCategorySnapshot,
  type NavbarRefreshOutcome,
  reconcileNavbarSnapshot,
  shouldStartTabReturnRefresh,
} from "@lib/data/navbar-category-snapshot"
import { useEffect, useRef, useState } from "react"

const getErrorRequestId = (error: unknown): string | undefined => {
  if (!(error instanceof ApiError) || !error.details || typeof error.details !== "object") {
    return undefined
  }

  const candidate = (error.details as { requestId?: unknown }).requestId
  return typeof candidate === "string" && candidate.length > 0
    ? candidate
    : undefined
}

/**
 * Keeps the mounted Header category snapshot fresh when an inactive tab
 * becomes visible past its validation deadline without reloading the document.
 */
export const useNavbarCategoryRefresh = (
  initialSnapshot: NavbarCategorySnapshot,
  retryCooldownMs = NAVBAR_REFRESH_RETRY_COOLDOWN_MS,
) => {
  const [trackedInitial, setTrackedInitial] = useState(initialSnapshot)
  const [snapshot, setSnapshot] = useState(initialSnapshot)
  const [refreshOutcome, setRefreshOutcome] =
    useState<NavbarRefreshOutcome>("none")
  const [lastRefreshRequestId, setLastRefreshRequestId] = useState<
    string | undefined
  >(undefined)

  if (trackedInitial !== initialSnapshot) {
    setTrackedInitial(initialSnapshot)
    setSnapshot((current) => reconcileNavbarSnapshot(current, initialSnapshot))
  }

  const snapshotRef = useRef(snapshot)
  const inFlightControllerRef = useRef<AbortController | null>(null)
  const lastFailureAtRef = useRef<number | null>(null)
  const wasHiddenRef = useRef(false)
  const isMountedRef = useRef(true)
  const requestSeqRef = useRef(0)

  useEffect(() => {
    snapshotRef.current = snapshot
  }, [snapshot])

  useEffect(() => {
    isMountedRef.current = true
    wasHiddenRef.current = document.visibilityState === "hidden"

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        wasHiddenRef.current = true
        return
      }

      if (document.visibilityState !== "visible" || !wasHiddenRef.current) {
        return
      }

      wasHiddenRef.current = false
      const nowMs = Date.now()
      const currentSnapshot = snapshotRef.current

      if (
        !shouldStartTabReturnRefresh({
          snapshot: currentSnapshot,
          nowMs,
          isInFlight: Boolean(inFlightControllerRef.current),
          lastFailureAtMs: lastFailureAtRef.current,
          retryCooldownMs,
        })
      ) {
        return
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        lastFailureAtRef.current = nowMs
        setRefreshOutcome(
          hasUsableNavbarCategories(currentSnapshot)
            ? "refresh_failed_preserved"
            : "refresh_failed_cold",
        )
        return
      }

      const controller = new AbortController()
      inFlightControllerRef.current = controller
      const requestSeq = ++requestSeqRef.current

      categoryService
        .refreshNavbar({ signal: controller.signal })
        .then((response) => {
          if (!isMountedRef.current || requestSeq !== requestSeqRef.current) {
            return
          }

          const latestSnapshot = snapshotRef.current
          const result = applyNavbarRefreshResponse({
            current: latestSnapshot,
            response,
            nowMs: Date.now(),
          })

          snapshotRef.current = result.snapshot
          setSnapshot(result.snapshot)
          setRefreshOutcome(result.outcome)

          if (result.refreshRequestId) {
            setLastRefreshRequestId(result.refreshRequestId)
          }

          lastFailureAtRef.current = result.failed ? Date.now() : null
        })
        .catch((error: unknown) => {
          if (
            !isMountedRef.current ||
            controller.signal.aborted ||
            requestSeq !== requestSeqRef.current
          ) {
            return
          }

          if (
            error instanceof ApiError &&
            isValidNavbarCategoryRefreshResponse(error.details)
          ) {
            const latestSnapshot = snapshotRef.current
            const result = applyNavbarRefreshResponse({
              current: latestSnapshot,
              response: error.details,
              nowMs: Date.now(),
            })

            snapshotRef.current = result.snapshot
            setSnapshot(result.snapshot)
            setRefreshOutcome(result.outcome)

            if (result.refreshRequestId) {
              setLastRefreshRequestId(result.refreshRequestId)
            }

            lastFailureAtRef.current = result.failed ? Date.now() : null
            return
          }

          lastFailureAtRef.current = Date.now()
          setRefreshOutcome(
            hasUsableNavbarCategories(snapshotRef.current)
              ? "refresh_failed_preserved"
              : "refresh_failed_cold",
          )

          const errorRequestId = getErrorRequestId(error)
          if (errorRequestId) {
            setLastRefreshRequestId(errorRequestId)
          }
        })
        .finally(() => {
          if (inFlightControllerRef.current === controller) {
            inFlightControllerRef.current = null
          }
        })
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      isMountedRef.current = false
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      if (inFlightControllerRef.current) {
        inFlightControllerRef.current.abort()
        inFlightControllerRef.current = null
      }
    }
  }, [retryCooldownMs])

  return {
    snapshot,
    refreshOutcome,
    lastRefreshRequestId,
  }
}

"use client"

import { useEffect } from "react"
import "./script"

let hasFinalizedDocumentReload = false

const SCROLL_INTERACTION_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  "Space",
  " ",
  "Home",
  "End",
])

const isReloadNavigation = (): boolean => {
  if (typeof performance === "undefined") {
    return false
  }

  const navEntry = performance.getEntriesByType?.("navigation")?.[0] as
    | PerformanceNavigationTiming
    | undefined

  return navEntry?.type === "reload"
}

export default function ReloadScrollReset() {
  useEffect(() => {
    if (
      hasFinalizedDocumentReload ||
      window.__petshopReloadScrollResetFinalized
    ) {
      hasFinalizedDocumentReload = true
      return
    }

    // When the synchronous head script is actively managing this reload,
    // it already owns resetTop() and hydration-independent scrollRestoration cleanup.
    if (window.__petshopReloadScrollResetPending) {
      return
    }

    // Fallback path only if the synchronous head script did not run.
    if (!isReloadNavigation() || window.location.hash) {
      hasFinalizedDocumentReload = true
      return
    }

    if ("scrollRestoration" in history) {
      if (window.__petshopPrevScrollRestoration === undefined) {
        window.__petshopPrevScrollRestoration = history.scrollRestoration
      }
      history.scrollRestoration = "manual"
    }

    let userInteracted = Boolean(window.__petshopReloadUserInteracted)
    let rafId: number | null = null

    const cleanupListeners = () => {
      window.removeEventListener("load", scheduleFinalize)
      window.removeEventListener("pagehide", finalize)
      window.removeEventListener("wheel", onUserInteract)
      window.removeEventListener("touchstart", onUserInteract)
      window.removeEventListener("touchmove", onUserInteract)
      window.removeEventListener("pointerdown", onUserInteract)
      window.removeEventListener("keydown", onKeyDown)
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const finalize = () => {
      if (hasFinalizedDocumentReload) {
        return
      }

      hasFinalizedDocumentReload = true
      window.__petshopReloadScrollResetFinalized = true
      window.__petshopReloadScrollResetPending = false

      if ("scrollRestoration" in history) {
        const previous = window.__petshopPrevScrollRestoration
        history.scrollRestoration = previous === "manual" ? "manual" : "auto"
        delete window.__petshopPrevScrollRestoration
      }

      cleanupListeners()
    }

    const scheduleFinalize = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        finalize()
      })
    }

    const onUserInteract = () => {
      userInteracted = true
      finalize()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (SCROLL_INTERACTION_KEYS.has(event.key)) {
        onUserInteract()
      }
    }

    if (
      !userInteracted &&
      !window.__petshopReloadResetDoneAtLoad &&
      window.scrollY !== 0
    ) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" })
    }

    if (userInteracted) {
      finalize()
      return
    }

    window.addEventListener("pagehide", finalize)
    window.addEventListener("wheel", onUserInteract, { passive: true })
    window.addEventListener("touchstart", onUserInteract, { passive: true })
    window.addEventListener("touchmove", onUserInteract, { passive: true })
    window.addEventListener("pointerdown", onUserInteract, { passive: true })
    window.addEventListener("keydown", onKeyDown, { passive: true })

    if (document.readyState === "complete") {
      scheduleFinalize()
    } else {
      window.addEventListener("load", scheduleFinalize, { once: true })
    }

    return cleanupListeners
  }, [])

  return null
}

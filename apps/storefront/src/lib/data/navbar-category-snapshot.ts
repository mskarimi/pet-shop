export type NavbarCategory = {
  id: string
  name: string
  handle: string
  rank?: number | null
  parent_category_id?: string | null
  category_children?: NavbarCategory[]
}

export type NavbarEmptyClassification =
  | "authoritative_empty"
  | "unclassified_empty"

export type NavbarSnapshotState =
  | "populated"
  | "authoritative_empty"
  | "unclassified_empty"
  | "cold_fallback"

export type NavbarRenderMode = "build_prerender" | "runtime_server" | "unknown"

export type NavbarServerCacheState =
  | "fresh"
  | "stale"
  | "cold_fallback"
  | "unclassified_empty"

export type NavbarRefreshOutcome =
  | "none"
  | "applied_fresh"
  | "applied_authoritative_empty"
  | "ignored_stale_response"
  | "unclassified_empty_preserved"
  | "unclassified_empty_cold"
  | "persistence_failed_preserved"
  | "persistence_failed_cold"
  | "refresh_failed_preserved"
  | "refresh_failed_cold"

export type NavbarCategorySnapshot = {
  categories: NavbarCategory[]
  state: NavbarSnapshotState
  validatedAtMs: number | null
  expiresAtMs: number | null
  serverCacheState: NavbarServerCacheState
  renderMode: NavbarRenderMode
  requestId?: string
}

export type NavbarCategoryRefreshResponse =
  | {
      status: "fresh"
      snapshot: NavbarCategorySnapshot
      source: "cache" | "upstream"
      requestId: string
    }
  | {
      status: "authoritative_empty"
      snapshot: NavbarCategorySnapshot
      source: "cache" | "upstream"
      requestId: string
    }
  | {
      status: "unclassified_empty"
      snapshot: null
      source: "upstream"
      requestId: string
    }
  | {
      status: "persistence_failure"
      snapshot: null
      source: "upstream" | "cache"
      requestId: string
    }
  | {
      status: "upstream_failure"
      snapshot: null
      source: "upstream"
      requestId: string
    }

export const NAVBAR_CATEGORY_TTL_MS = 3_600_000
export const NAVBAR_REFRESH_RETRY_COOLDOWN_MS = 15_000

const VALID_SNAPSHOT_STATES = new Set<NavbarSnapshotState>([
  "populated",
  "authoritative_empty",
  "unclassified_empty",
  "cold_fallback",
])

const VALID_RENDER_MODES = new Set<NavbarRenderMode>([
  "build_prerender",
  "runtime_server",
  "unknown",
])

const VALID_SERVER_CACHE_STATES = new Set<NavbarServerCacheState>([
  "fresh",
  "stale",
  "cold_fallback",
  "unclassified_empty",
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const isOptionalFiniteNumberOrNull = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === "number" && Number.isFinite(value))

const isOptionalStringOrNull = (value: unknown): boolean =>
  value === undefined || value === null || typeof value === "string"

/**
 * Validates that a serialized category node has the shape required by the Header.
 */
export const isValidNavbarCategory = (
  value: unknown,
  seen: Set<unknown> = new Set(),
): value is NavbarCategory => {
  if (!isRecord(value) || seen.has(value)) {
    return false
  }

  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name) ||
    !isNonEmptyString(value.handle) ||
    !isOptionalFiniteNumberOrNull(value.rank) ||
    !isOptionalStringOrNull(value.parent_category_id)
  ) {
    return false
  }

  if (value.category_children === undefined) {
    return true
  }

  if (!Array.isArray(value.category_children)) {
    return false
  }

  seen.add(value)
  const childrenValid = value.category_children.every((child) =>
    isValidNavbarCategory(child, seen),
  )
  seen.delete(value)

  return childrenValid
}

/**
 * Validates a serialized Header category snapshot and its freshness metadata.
 */
export const isValidNavbarCategorySnapshot = (
  value: unknown,
): value is NavbarCategorySnapshot => {
  if (!isRecord(value)) {
    return false
  }

  if (
    !Array.isArray(value.categories) ||
    !value.categories.every((category) => isValidNavbarCategory(category)) ||
    typeof value.state !== "string" ||
    !VALID_SNAPSHOT_STATES.has(value.state as NavbarSnapshotState) ||
    typeof value.renderMode !== "string" ||
    !VALID_RENDER_MODES.has(value.renderMode as NavbarRenderMode) ||
    typeof value.serverCacheState !== "string" ||
    !VALID_SERVER_CACHE_STATES.has(
      value.serverCacheState as NavbarServerCacheState,
    ) ||
    !(value.requestId === undefined || typeof value.requestId === "string")
  ) {
    return false
  }

  const hasValidTimestamps =
    typeof value.validatedAtMs === "number" &&
    Number.isFinite(value.validatedAtMs) &&
    typeof value.expiresAtMs === "number" &&
    Number.isFinite(value.expiresAtMs) &&
    value.expiresAtMs > value.validatedAtMs

  if (value.state === "populated") {
    return hasValidTimestamps && value.categories.length > 0
  }

  if (value.state === "authoritative_empty") {
    return hasValidTimestamps && value.categories.length === 0
  }

  return (
    value.categories.length === 0 &&
    (value.validatedAtMs === null ||
      (typeof value.validatedAtMs === "number" &&
        Number.isFinite(value.validatedAtMs))) &&
    (value.expiresAtMs === null ||
      (typeof value.expiresAtMs === "number" &&
        Number.isFinite(value.expiresAtMs)))
  )
}

/**
 * Validates a response returned by the Header category refresh route.
 */
export const isValidNavbarCategoryRefreshResponse = (
  value: unknown,
): value is NavbarCategoryRefreshResponse => {
  if (!isRecord(value) || !isNonEmptyString(value.requestId)) {
    return false
  }

  if (value.status === "fresh" || value.status === "authoritative_empty") {
    if (
      (value.source !== "cache" && value.source !== "upstream") ||
      !isValidNavbarCategorySnapshot(value.snapshot)
    ) {
      return false
    }

    if (value.status === "fresh") {
      return value.snapshot.state === "populated"
    }

    return value.snapshot.state === "authoritative_empty"
  }

  if (
    value.status === "unclassified_empty" ||
    value.status === "upstream_failure"
  ) {
    return value.snapshot === null && value.source === "upstream"
  }

  if (value.status === "persistence_failure") {
    return (
      value.snapshot === null &&
      (value.source === "upstream" || value.source === "cache")
    )
  }

  return false
}

export const hasUsableNavbarCategories = (
  snapshot: NavbarCategorySnapshot,
): boolean => snapshot.state === "populated" && snapshot.categories.length > 0

export const isNavbarSnapshotExpired = (
  snapshot: NavbarCategorySnapshot,
  nowMs: number,
): boolean => snapshot.expiresAtMs === null || nowMs >= snapshot.expiresAtMs

export const shouldStartTabReturnRefresh = ({
  snapshot,
  nowMs,
  isInFlight,
  lastFailureAtMs,
  retryCooldownMs = NAVBAR_REFRESH_RETRY_COOLDOWN_MS,
}: {
  snapshot: NavbarCategorySnapshot
  nowMs: number
  isInFlight: boolean
  lastFailureAtMs: number | null
  retryCooldownMs?: number
}): boolean => {
  if (isInFlight) {
    return false
  }

  if (!isNavbarSnapshotExpired(snapshot, nowMs)) {
    return false
  }

  if (lastFailureAtMs !== null && nowMs - lastFailureAtMs < retryCooldownMs) {
    return false
  }

  return true
}

/**
 * Reconciles an incoming server snapshot during SPA navigation without allowing
 * older prerendered snapshots or transient fallbacks to overwrite newer data.
 */
export const reconcileNavbarSnapshot = (
  current: NavbarCategorySnapshot,
  incoming: NavbarCategorySnapshot,
): NavbarCategorySnapshot => {
  if (
    (incoming.state === "cold_fallback" ||
      incoming.state === "unclassified_empty") &&
    hasUsableNavbarCategories(current)
  ) {
    return current
  }

  if (current.validatedAtMs !== null && incoming.validatedAtMs !== null) {
    if (incoming.validatedAtMs <= current.validatedAtMs) {
      return current
    }

    if (
      incoming.state === "populated" ||
      incoming.state === "authoritative_empty"
    ) {
      return incoming
    }

    return current
  }

  if (current.validatedAtMs === null && incoming.validatedAtMs !== null) {
    return incoming
  }

  return current
}

/**
 * Applies a server refresh response to the mounted Header snapshot while
 * preserving usable roots and existing deadlines across errors and stale data.
 */
export const applyNavbarRefreshResponse = ({
  current,
  response,
  nowMs,
}: {
  current: NavbarCategorySnapshot
  response: unknown
  nowMs: number
}): {
  snapshot: NavbarCategorySnapshot
  outcome: NavbarRefreshOutcome
  failed: boolean
  refreshRequestId?: string
} => {
  if (!isValidNavbarCategoryRefreshResponse(response)) {
    return {
      snapshot: current,
      outcome: hasUsableNavbarCategories(current)
        ? "refresh_failed_preserved"
        : "refresh_failed_cold",
      failed: true,
    }
  }

  if (response.status === "upstream_failure") {
    return {
      snapshot: current,
      outcome: hasUsableNavbarCategories(current)
        ? "refresh_failed_preserved"
        : "refresh_failed_cold",
      failed: true,
      refreshRequestId: response.requestId,
    }
  }

  if (response.status === "persistence_failure") {
    return {
      snapshot: current,
      outcome: hasUsableNavbarCategories(current)
        ? "persistence_failed_preserved"
        : "persistence_failed_cold",
      failed: true,
      refreshRequestId: response.requestId,
    }
  }

  if (response.status === "unclassified_empty") {
    if (hasUsableNavbarCategories(current)) {
      return {
        snapshot: current,
        outcome: "unclassified_empty_preserved",
        failed: true,
        refreshRequestId: response.requestId,
      }
    }

    return {
      snapshot: {
        categories: [],
        state: "unclassified_empty",
        validatedAtMs: null,
        expiresAtMs: null,
        serverCacheState: "unclassified_empty",
        renderMode: "runtime_server",
        requestId: response.requestId,
      },
      outcome: "unclassified_empty_cold",
      failed: true,
      refreshRequestId: response.requestId,
    }
  }

  const nextSnapshot = response.snapshot

  if (
    nextSnapshot.validatedAtMs === null ||
    nextSnapshot.expiresAtMs === null ||
    nextSnapshot.expiresAtMs <= nextSnapshot.validatedAtMs ||
    nextSnapshot.expiresAtMs <= nowMs
  ) {
    return {
      snapshot: current,
      outcome: hasUsableNavbarCategories(current)
        ? "refresh_failed_preserved"
        : "refresh_failed_cold",
      failed: true,
      refreshRequestId: response.requestId,
    }
  }

  if (
    current.validatedAtMs !== null &&
    nextSnapshot.validatedAtMs < current.validatedAtMs
  ) {
    return {
      snapshot: current,
      outcome: "ignored_stale_response",
      failed: false,
      refreshRequestId: response.requestId,
    }
  }

  return {
    snapshot: nextSnapshot,
    outcome:
      response.status === "fresh"
        ? "applied_fresh"
        : "applied_authoritative_empty",
    failed: false,
    refreshRequestId: response.requestId,
  }
}

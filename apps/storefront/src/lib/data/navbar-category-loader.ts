import { randomUUID } from "node:crypto"
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises"
import { hostname } from "node:os"
import path from "node:path"
import type { HttpTypes } from "@medusajs/types"

import type { CategoryListResponse } from "@lib/api/services/categories"
import {
  isValidNavbarCategory,
  NAVBAR_CATEGORY_TTL_MS,
  type NavbarCategory,
  type NavbarCategoryRefreshResponse,
  type NavbarCategorySnapshot,
  type NavbarEmptyClassification,
  type NavbarRenderMode,
} from "@lib/data/navbar-category-snapshot"

export const NAVBAR_CATEGORY_PAGE_LIMIT = 100
export const NAVBAR_CATEGORY_MAX_PAGES = 50
export const NAVBAR_CATEGORY_FIELDS =
  "*category_children, *parent_category, *parent_category.parent_category"

export const UNCLASSIFIED_EMPTY_ERROR_MESSAGE =
  "Navbar category response was unclassified empty"
export const UPSTREAM_FAILURE_ERROR_MESSAGE = "Navbar category request failed"
export const SNAPSHOT_PERSISTENCE_FAILURE_ERROR_MESSAGE =
  "Navbar category snapshot persistence failed"

export const DEFAULT_SNAPSHOT_LOCK_TIMEOUT_MS = 2_000
export const DEFAULT_SNAPSHOT_STALE_LOCK_MS = 10_000
export const DEFAULT_SNAPSHOT_LOCK_RETRY_INTERVAL_MS = 20

const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/
const PROCESS_INSTANCE_ID = randomUUID()

const normalizeSafeRequestId = (value: unknown): string | undefined =>
  typeof value === "string" && SAFE_REQUEST_ID_PATTERN.test(value)
    ? value
    : undefined

export class UnclassifiedEmptyNavbarCategoriesError extends Error {
  readonly requestId?: string

  constructor(requestId?: string) {
    super(UNCLASSIFIED_EMPTY_ERROR_MESSAGE)
    this.name = "UnclassifiedEmptyNavbarCategoriesError"
    const safeId = normalizeSafeRequestId(requestId)
    if (safeId) {
      this.requestId = safeId
    }
  }
}

export class UpstreamNavbarCategoriesError extends Error {
  readonly requestId?: string

  constructor(requestId?: string) {
    super(UPSTREAM_FAILURE_ERROR_MESSAGE)
    this.name = "UpstreamNavbarCategoriesError"
    const safeId = normalizeSafeRequestId(requestId)
    if (safeId) {
      this.requestId = safeId
    }
  }
}

export class SnapshotPersistenceNavbarCategoriesError extends Error {
  readonly requestId?: string

  constructor(requestId?: string) {
    super(SNAPSHOT_PERSISTENCE_FAILURE_ERROR_MESSAGE)
    this.name = "SnapshotPersistenceNavbarCategoriesError"
    const safeId = normalizeSafeRequestId(requestId)
    if (safeId) {
      this.requestId = safeId
    }
  }
}

class IncompleteNavbarCategoryPaginationError extends Error {
  constructor() {
    super("Navbar category pagination exceeded safety limit")
    this.name = "IncompleteNavbarCategoryPaginationError"
  }
}

export const isUnclassifiedEmptyError = (error: unknown): boolean =>
  error instanceof UnclassifiedEmptyNavbarCategoriesError ||
  (error instanceof Error &&
    error.message === UNCLASSIFIED_EMPTY_ERROR_MESSAGE)

export const isSnapshotPersistenceError = (error: unknown): boolean =>
  error instanceof SnapshotPersistenceNavbarCategoriesError ||
  (error instanceof Error &&
    error.message === SNAPSHOT_PERSISTENCE_FAILURE_ERROR_MESSAGE)

/**
 * Extracts only validated attempt correlation IDs from sanitized loader errors
 * without reading arbitrary fields off raw upstream exceptions.
 */
export const getNavbarCategoryErrorRequestId = (
  error: unknown,
): string | undefined => {
  if (
    error instanceof UpstreamNavbarCategoriesError ||
    error instanceof UnclassifiedEmptyNavbarCategoriesError ||
    error instanceof SnapshotPersistenceNavbarCategoriesError
  ) {
    return normalizeSafeRequestId(error.requestId)
  }

  if (
    error instanceof Error &&
    ((error.name === "UpstreamNavbarCategoriesError" &&
      error.message === UPSTREAM_FAILURE_ERROR_MESSAGE) ||
      (error.name === "UnclassifiedEmptyNavbarCategoriesError" &&
        error.message === UNCLASSIFIED_EMPTY_ERROR_MESSAGE) ||
      (error.name === "SnapshotPersistenceNavbarCategoriesError" &&
        error.message === SNAPSHOT_PERSISTENCE_FAILURE_ERROR_MESSAGE))
  ) {
    return normalizeSafeRequestId((error as { requestId?: unknown }).requestId)
  }

  return undefined
}

export type CachedNavbarCategoryEntry = {
  categories: NavbarCategory[]
  state: "populated" | "authoritative_empty"
  validatedAtMs: number
  expiresAtMs: number
  requestId: string
  committedBy?: "ssr_cache" | "tab_return_refresh"
}

export type NavbarCategorySnapshotStore = {
  read: () => Promise<CachedNavbarCategoryEntry | null>
  write: (
    entry: CachedNavbarCategoryEntry,
  ) => Promise<CachedNavbarCategoryEntry | void>
}

export type FileNavbarCategorySnapshotStoreFs = {
  mkdir: typeof mkdir
  readdir: typeof readdir
  readFile: typeof readFile
  rename: typeof rename
  rm: typeof rm
  rmdir: typeof rmdir
  unlink: typeof unlink
  writeFile: typeof writeFile
}

export type FileNavbarCategorySnapshotStoreOptions = {
  lockTimeoutMs?: number
  staleLockMs?: number
  lockRetryIntervalMs?: number
  now?: () => number
  monotonicNow?: () => number
  sleep?: (ms: number) => Promise<void>
  isProcessAlive?: (pid: number) => boolean
  hostname?: string
  fs?: Partial<FileNavbarCategorySnapshotStoreFs>
  hooks?: {
    beforeLockAcquire?: () => Promise<void> | void
    afterLockAcquire?: () => Promise<void> | void
    beforeReadExisting?: () => Promise<void> | void
    afterReadExisting?: () => Promise<void> | void
    beforeTempWrite?: () => Promise<void> | void
    beforeRename?: () => Promise<void> | void
    onLockContention?: () => Promise<void> | void
    beforeStaleReclaim?: () => Promise<void> | void
  }
}

export type NavbarCategoryAvailability =
  | {
      kind: "categories"
      categories: NavbarCategory[]
      snapshot: NavbarCategorySnapshot
    }
  | {
      kind: "unclassified_empty"
      categories: []
      snapshot: NavbarCategorySnapshot
    }
  | {
      kind: "fallback"
      categories: []
      snapshot: NavbarCategorySnapshot
    }

export type NavbarCategoryRefreshResult = {
  status: 200 | 503
  body: NavbarCategoryRefreshResponse
  headers: Record<string, string>
}

export type NavbarEmptyClassifier = (context: {
  rawCount: number
  excludedOrphanCount: number
}) => NavbarEmptyClassification

type NavbarCategoryPageFetcher = (params: {
  fields: string
  limit: number
  offset: number
}) => Promise<CategoryListResponse>

type NavbarCategoryControllerDependencies = {
  listCategoryPage: NavbarCategoryPageFetcher
  buildNavbarTree: (categories: HttpTypes.StoreProductCategory[]) => {
    tree: NavbarCategory[]
    excludedOrphanCount: number
  }
  classifyEmpty?: NavbarEmptyClassifier
  now?: () => number
  createRequestId?: () => string
  onEvent?: (event: string, details?: object) => void
  ttlMs?: number
  recentCoalesceWindowMs?: number
  pageSize?: number
  maxPages?: number
  snapshotStore?: NavbarCategorySnapshotStore
}

const getSafeErrorMetadata = (
  error: unknown,
): { statusCode?: number; errorKind: string } => {
  if (
    error instanceof IncompleteNavbarCategoryPaginationError ||
    (error instanceof Error &&
      error.name === "IncompleteNavbarCategoryPaginationError")
  ) {
    return { errorKind: "incomplete_pagination" }
  }

  if (!error || typeof error !== "object") {
    return { errorKind: "network_or_invalid" }
  }

  const record = error as {
    status?: unknown
    code?: unknown
    response?: { status?: unknown }
  }

  const rawStatus =
    typeof record.status === "number"
      ? record.status
      : typeof record.response?.status === "number"
        ? record.response.status
        : undefined
  const statusCode =
    typeof rawStatus === "number" && Number.isFinite(rawStatus)
      ? rawStatus
      : undefined
  const code = typeof record.code === "string" ? record.code : undefined

  if (
    statusCode === 408 ||
    statusCode === 504 ||
    code === "ECONNABORTED" ||
    code === "ETIMEDOUT"
  ) {
    return { statusCode, errorKind: "timeout" }
  }

  if (statusCode !== undefined) {
    return { statusCode, errorKind: "http_error" }
  }

  return { errorKind: "network_or_invalid" }
}

/**
 * Fetches every published category page from Medusa using verified offset/limit
 * pagination so catalogs larger than 100 records are never silently truncated.
 */
export const fetchAllNavbarCategories = async ({
  listCategoryPage,
  pageSize = NAVBAR_CATEGORY_PAGE_LIMIT,
  maxPages = NAVBAR_CATEGORY_MAX_PAGES,
}: {
  listCategoryPage: NavbarCategoryPageFetcher
  pageSize?: number
  maxPages?: number
}): Promise<{
  categories: HttpTypes.StoreProductCategory[]
  pageCount: number
}> => {
  const allCategories: HttpTypes.StoreProductCategory[] = []
  let offset = 0
  let pageCount = 0
  let reportedCount: number | undefined
  let reachedConfirmedEnd = false

  while (pageCount < maxPages) {
    const response = await listCategoryPage({
      fields: NAVBAR_CATEGORY_FIELDS,
      limit: pageSize,
      offset,
    })

    if (!response || !Array.isArray(response.product_categories)) {
      throw new Error("Invalid category list response")
    }

    const pageItems = response.product_categories
    allCategories.push(...pageItems)
    pageCount += 1

    if (
      typeof response.count === "number" &&
      Number.isFinite(response.count) &&
      response.count >= 0
    ) {
      reportedCount = response.count
    }

    const effectiveLimit =
      typeof response.limit === "number" &&
      Number.isFinite(response.limit) &&
      response.limit > 0
        ? response.limit
        : pageSize

    if (pageItems.length === 0) {
      reachedConfirmedEnd =
        reportedCount === undefined || offset >= reportedCount
      break
    }

    offset += pageItems.length

    if (reportedCount !== undefined) {
      if (offset >= reportedCount) {
        reachedConfirmedEnd = true
        break
      }
    } else if (pageItems.length < effectiveLimit) {
      reachedConfirmedEnd = true
      break
    }
  }

  if (!reachedConfirmedEnd) {
    throw new IncompleteNavbarCategoryPaginationError()
  }

  return {
    categories: allCategories,
    pageCount,
  }
}

export const isValidCachedNavbarCategoryEntry = (
  value: unknown,
): value is CachedNavbarCategoryEntry => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false
  }

  const candidate = value as Record<string, unknown>
  if (
    !Array.isArray(candidate.categories) ||
    !candidate.categories.every((category) => isValidNavbarCategory(category)) ||
    (candidate.state !== "populated" &&
      candidate.state !== "authoritative_empty") ||
    typeof candidate.validatedAtMs !== "number" ||
    !Number.isFinite(candidate.validatedAtMs) ||
    typeof candidate.expiresAtMs !== "number" ||
    !Number.isFinite(candidate.expiresAtMs) ||
    candidate.expiresAtMs <= candidate.validatedAtMs ||
    typeof candidate.requestId !== "string" ||
    candidate.requestId.length === 0 ||
    !(
      candidate.committedBy === undefined ||
      candidate.committedBy === "ssr_cache" ||
      candidate.committedBy === "tab_return_refresh"
    )
  ) {
    return false
  }

  if (candidate.state === "populated") {
    return candidate.categories.length > 0
  }

  return candidate.categories.length === 0
}

const shouldKeepExistingEntry = (
  existing: CachedNavbarCategoryEntry,
  incoming: CachedNavbarCategoryEntry,
): boolean =>
  existing.validatedAtMs > incoming.validatedAtMs ||
  (existing.validatedAtMs === incoming.validatedAtMs &&
    existing.categories.length > 0 &&
    incoming.categories.length === 0)

type SnapshotLockMetadata = {
  token: string
  pid: number
  hostname: string
  instanceId?: string
  acquiredAtMs: number
}

const isValidLockMetadata = (value: unknown): value is SnapshotLockMetadata => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.token === "string" &&
    candidate.token.length > 0 &&
    typeof candidate.pid === "number" &&
    Number.isInteger(candidate.pid) &&
    candidate.pid > 0 &&
    typeof candidate.hostname === "string" &&
    candidate.hostname.length > 0 &&
    (candidate.instanceId === undefined ||
      (typeof candidate.instanceId === "string" &&
        candidate.instanceId.length > 0)) &&
    typeof candidate.acquiredAtMs === "number" &&
    Number.isFinite(candidate.acquiredAtMs)
  )
}

const isProcessAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }

  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code !== "ESRCH"
  }
}

const delayMs = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

type LockClassification =
  | { kind: "live"; metadata: SnapshotLockMetadata }
  | { kind: "unreadable_waiting"; firstUnreadableAtMs: number }
  | {
      kind: "reclaimable"
      reason: "dead_local_owner" | "foreign_host_expired" | "corrupt"
      token?: string
    }

/**
 * Atomically persists confirmed Navbar category snapshots on disk using an
 * atomic directory-token lock (`<file>.lock/<token>.lock`) around
 * compare-and-publish so independent writers on the same host cannot publish
 * older validations out of order or remove another writer's live lock.
 *
 * Supported filesystem and process guarantees:
 * - Single-host POSIX local filesystem supporting atomic directory
 *   `rename(2)` (succeeding over nonexistent or empty directories and failing
 *   with `ENOTEMPTY`/`EEXIST` over non-empty directories), empty-only
 *   `rmdir(2)`, token-scoped `unlink(2)`, and same-directory atomic file
 *   `rename(2)` within a shared PID namespace.
 * - Live local lock owners are never preempted by age (`staleLockMs`), keeping
 *   compare-and-publish mutually exclusive without an uncloseable
 *   token-check-then-rename TOCTOU window.
 * - Genuinely dead local PIDs, recycled self-PIDs (`instanceId` mismatch),
 *   expired foreign-host locks, and corrupt lock entries are reclaimed by
 *   unlinking only the exact observed stale `<token>.lock` filename and
 *   attempting empty-only `rmdir(2)` on `<file>.lock`, so a delayed contender
 *   can never unlink or remove a replacement live lock.
 * - PID reuse by an unrelated live local process fails closed (waits or times
 *   out). Multi-host shared filesystems (e.g., NFS) without atomic local
 *   directory/PID guarantees are out of scope and require an external lock/store.
 */
export const createFileNavbarCategorySnapshotStore = (
  filePath: string,
  options: FileNavbarCategorySnapshotStoreOptions = {},
): NavbarCategorySnapshotStore => {
  const lockDirPath = `${filePath}.lock`
  const lockTimeoutMs =
    options.lockTimeoutMs ?? DEFAULT_SNAPSHOT_LOCK_TIMEOUT_MS
  const staleLockMs = options.staleLockMs ?? DEFAULT_SNAPSHOT_STALE_LOCK_MS
  const lockRetryIntervalMs =
    options.lockRetryIntervalMs ?? DEFAULT_SNAPSHOT_LOCK_RETRY_INTERVAL_MS
  const lockNow = options.now ?? (() => Date.now())
  const monotonicNow = options.monotonicNow ?? (() => performance.now())
  const sleep = options.sleep ?? delayMs
  const checkProcessAlive = options.isProcessAlive ?? isProcessAlive
  const currentHost = options.hostname ?? hostname()
  const fsOps: FileNavbarCategorySnapshotStoreFs = {
    mkdir: options.fs?.mkdir ?? mkdir,
    readdir: options.fs?.readdir ?? readdir,
    readFile: options.fs?.readFile ?? readFile,
    rename: options.fs?.rename ?? rename,
    rm: options.fs?.rm ?? rm,
    rmdir: options.fs?.rmdir ?? rmdir,
    unlink: options.fs?.unlink ?? unlink,
    writeFile: options.fs?.writeFile ?? writeFile,
  }

  const read = async (): Promise<CachedNavbarCategoryEntry | null> => {
    try {
      const raw = await fsOps.readFile(filePath, "utf8")
      const parsed: unknown = JSON.parse(raw)
      return isValidCachedNavbarCategoryEntry(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  const createLockMetadata = (token: string): SnapshotLockMetadata => ({
    token,
    pid: process.pid,
    hostname: currentHost,
    instanceId: PROCESS_INSTANCE_ID,
    acquiredAtMs: lockNow(),
  })

  const isLockContentionError = (error: unknown): boolean => {
    const code = (error as NodeJS.ErrnoException)?.code
    return code === "ENOTEMPTY" || code === "EEXIST"
  }

  const tryAcquireLockDir = async (
    metadata: SnapshotLockMetadata,
  ): Promise<boolean> => {
    const initDirPath = `${lockDirPath}.init.${process.pid}.${randomUUID().slice(0, 8)}`
    const tokenFilePath = path.join(initDirPath, `${metadata.token}.lock`)
    let acquired = false
    try {
      await fsOps.mkdir(initDirPath)
      await fsOps.writeFile(tokenFilePath, JSON.stringify(metadata), "utf8")
      try {
        await fsOps.rename(initDirPath, lockDirPath)
        acquired = true
        return true
      } catch (renameError) {
        if (isLockContentionError(renameError)) {
          return false
        }
        throw renameError
      }
    } finally {
      if (!acquired) {
        await fsOps.rm(initDirPath, { recursive: true, force: true }).catch(
          () => undefined,
        )
      }
    }
  }

  const tryRemoveEmptyLockDir = async (): Promise<void> => {
    try {
      await fsOps.rmdir(lockDirPath)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === "ENOENT" || code === "ENOTEMPTY" || code === "EEXIST") {
        return
      }
      throw error
    }
  }

  const releaseOwnedLockDir = async (token: string): Promise<void> => {
    try {
      await fsOps
        .unlink(path.join(lockDirPath, `${token}.lock`))
        .catch(() => undefined)
      await fsOps.rmdir(lockDirPath).catch(() => undefined)
    } catch {
      // Never mask primary write errors or fail on already-released locks.
    }
  }

  const classifyLockState = (
    raw: string,
    firstUnreadableAtMs: number | null,
  ): LockClassification => {
    let parsedLock: unknown = null
    let parsedValid = false

    try {
      parsedLock = JSON.parse(raw)
      parsedValid = isValidLockMetadata(parsedLock)
    } catch {
      parsedValid = false
    }

    if (parsedValid && isValidLockMetadata(parsedLock)) {
      if (parsedLock.hostname === currentHost) {
        if (parsedLock.pid === process.pid) {
          if (
            typeof parsedLock.instanceId === "string" &&
            parsedLock.instanceId.length > 0 &&
            parsedLock.instanceId !== PROCESS_INSTANCE_ID
          ) {
            return {
              kind: "reclaimable",
              reason: "dead_local_owner",
              token: parsedLock.token,
            }
          }
          return { kind: "live", metadata: parsedLock }
        }

        if (!checkProcessAlive(parsedLock.pid)) {
          return {
            kind: "reclaimable",
            reason: "dead_local_owner",
            token: parsedLock.token,
          }
        }

        return { kind: "live", metadata: parsedLock }
      }

      if (lockNow() - parsedLock.acquiredAtMs >= staleLockMs) {
        return {
          kind: "reclaimable",
          reason: "foreign_host_expired",
          token: parsedLock.token,
        }
      }

      return { kind: "live", metadata: parsedLock }
    }

    const startedAt = firstUnreadableAtMs ?? monotonicNow()
    if (monotonicNow() - startedAt >= Math.min(staleLockMs, 250)) {
      return { kind: "reclaimable", reason: "corrupt" }
    }

    return { kind: "unreadable_waiting", firstUnreadableAtMs: startedAt }
  }

  const acquireLock = async (): Promise<string> => {
    await fsOps.mkdir(path.dirname(filePath), { recursive: true })
    const token = randomUUID()
    const startMonotonicMs = monotonicNow()
    const unreadableSinceByEntry = new Map<string, number>()

    const ensureNotTimedOut = () => {
      if (monotonicNow() - startMonotonicMs >= lockTimeoutMs) {
        throw new Error("Timed out acquiring navbar category snapshot lock")
      }
    }

    while (true) {
      if (await tryAcquireLockDir(createLockMetadata(token))) {
        return token
      }

      let entries: string[]
      try {
        entries = await fsOps.readdir(lockDirPath)
      } catch (readDirError) {
        if ((readDirError as NodeJS.ErrnoException)?.code === "ENOENT") {
          unreadableSinceByEntry.clear()
          ensureNotTimedOut()
          continue
        }
        throw readDirError
      }

      if (entries.length === 0) {
        unreadableSinceByEntry.clear()
        await tryRemoveEmptyLockDir()
        ensureNotTimedOut()
        continue
      }

      const currentEntrySet = new Set(entries)
      for (const trackedName of unreadableSinceByEntry.keys()) {
        if (!currentEntrySet.has(trackedName)) {
          unreadableSinceByEntry.delete(trackedName)
        }
      }

      let hasLiveOwner = false
      let hasWaitingEntry = false
      let sawDisappeared = false
      const reclaimableEntries: string[] = []

      for (const entryName of entries) {
        let rawLock: string
        try {
          rawLock = await fsOps.readFile(
            path.join(lockDirPath, entryName),
            "utf8",
          )
        } catch (readError) {
          if ((readError as NodeJS.ErrnoException)?.code === "ENOENT") {
            unreadableSinceByEntry.delete(entryName)
            sawDisappeared = true
            continue
          }
          throw readError
        }

        const lockState = classifyLockState(
          rawLock,
          unreadableSinceByEntry.get(entryName) ?? null,
        )

        if (lockState.kind === "live") {
          unreadableSinceByEntry.delete(entryName)
          hasLiveOwner = true
        } else if (lockState.kind === "unreadable_waiting") {
          unreadableSinceByEntry.set(entryName, lockState.firstUnreadableAtMs)
          hasWaitingEntry = true
        } else {
          unreadableSinceByEntry.delete(entryName)
          reclaimableEntries.push(entryName)
        }
      }

      if (reclaimableEntries.length > 0 && !hasLiveOwner) {
        await options.hooks?.beforeStaleReclaim?.()
        for (const entryName of reclaimableEntries) {
          unreadableSinceByEntry.delete(entryName)
          try {
            await fsOps.unlink(path.join(lockDirPath, entryName))
          } catch (unlinkError) {
            if ((unlinkError as NodeJS.ErrnoException)?.code !== "ENOENT") {
              throw unlinkError
            }
          }
        }
        if (!hasWaitingEntry) {
          await tryRemoveEmptyLockDir()
        }
        ensureNotTimedOut()
        continue
      }

      if (sawDisappeared && !hasLiveOwner && !hasWaitingEntry) {
        ensureNotTimedOut()
        continue
      }

      await options.hooks?.onLockContention?.()

      const elapsed = monotonicNow() - startMonotonicMs
      if (elapsed >= lockTimeoutMs) {
        throw new Error("Timed out acquiring navbar category snapshot lock")
      }

      await sleep(
        Math.min(lockRetryIntervalMs, Math.max(1, lockTimeoutMs - elapsed)),
      )
    }
  }

  const write = async (
    entry: CachedNavbarCategoryEntry,
  ): Promise<CachedNavbarCategoryEntry> => {
    if (!isValidCachedNavbarCategoryEntry(entry)) {
      throw new Error("Invalid navbar category cache entry")
    }

    await options.hooks?.beforeLockAcquire?.()
    const lockToken = await acquireLock()

    try {
      await options.hooks?.afterLockAcquire?.()
      await options.hooks?.beforeReadExisting?.()
      const existing = await read()
      await options.hooks?.afterReadExisting?.()

      if (existing && shouldKeepExistingEntry(existing, entry)) {
        return existing
      }

      await options.hooks?.beforeTempWrite?.()
      const tmpPath = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`

      try {
        await fsOps.writeFile(tmpPath, JSON.stringify(entry), "utf8")
        await options.hooks?.beforeRename?.()
        await fsOps.rename(tmpPath, filePath)
      } catch (error) {
        await fsOps.rm(tmpPath, { force: true }).catch(() => undefined)
        throw error
      }

      return entry
    } finally {
      await releaseOwnedLockDir(lockToken)
    }
  }

  return { read, write }
}

const pickPreferredEntry = (
  ...candidates: Array<CachedNavbarCategoryEntry | null | undefined>
): CachedNavbarCategoryEntry | null => {
  let best: CachedNavbarCategoryEntry | null = null

  for (const candidate of candidates) {
    if (!candidate) {
      continue
    }

    if (
      !best ||
      candidate.validatedAtMs > best.validatedAtMs ||
      (candidate.validatedAtMs === best.validatedAtMs &&
        candidate.categories.length > 0 &&
        best.categories.length === 0)
    ) {
      best = candidate
    }
  }

  return best
}

const defaultClassifyEmpty: NavbarEmptyClassifier = () =>
  // Verified Medusa GET /store/product-categories contract limitation:
  // HTTP 200 with [] provides no header, status, or body indicator proving
  // intentional emptiness, so empty responses are never cached as authoritative.
  "unclassified_empty"

const buildRefreshHeaders = ({
  requestId,
  status,
}: {
  requestId: string
  status: string
}): Record<string, string> => ({
  "Cache-Control": "private, no-store",
  "X-Navbar-Category-Request-Id": requestId,
  "X-Navbar-Category-Status": status,
})

const toSnapshot = (
  entry: CachedNavbarCategoryEntry,
  serverCacheState: "fresh" | "stale",
  renderMode: NavbarRenderMode,
): NavbarCategorySnapshot => ({
  categories: entry.categories,
  state: entry.state,
  validatedAtMs: entry.validatedAtMs,
  expiresAtMs: entry.expiresAtMs,
  serverCacheState,
  renderMode,
  requestId: entry.requestId,
})

export const createNavbarCategoryController = ({
  listCategoryPage,
  buildNavbarTree,
  classifyEmpty = defaultClassifyEmpty,
  now = () => Date.now(),
  createRequestId = () => `navcat_${Math.random().toString(36).slice(2, 10)}`,
  onEvent = () => undefined,
  ttlMs = NAVBAR_CATEGORY_TTL_MS,
  recentCoalesceWindowMs = 2_000,
  pageSize = NAVBAR_CATEGORY_PAGE_LIMIT,
  maxPages = NAVBAR_CATEGORY_MAX_PAGES,
  snapshotStore,
}: NavbarCategoryControllerDependencies) => {
  let inFlightLoad: Promise<CachedNavbarCategoryEntry> | null = null
  let recentConfirmed: {
    entry: CachedNavbarCategoryEntry
    completedAtMs: number
  } | null = null
  let hasSeenUsableCache = false
  let writeQueue: Promise<void> = Promise.resolve()

  const safeReadSnapshot =
    async (): Promise<CachedNavbarCategoryEntry | null> => {
      if (!snapshotStore) {
        return null
      }

      try {
        const stored = await snapshotStore.read()
        return isValidCachedNavbarCategoryEntry(stored) ? stored : null
      } catch {
        return null
      }
    }

  const commitConfirmedEntry = async (
    entry: CachedNavbarCategoryEntry,
    trigger: "ssr_cache" | "tab_return_refresh",
  ): Promise<CachedNavbarCategoryEntry> => {
    if (!snapshotStore) {
      if (entry.categories.length > 0) {
        hasSeenUsableCache = true
      }

      if (
        !recentConfirmed ||
        entry.validatedAtMs >= recentConfirmed.entry.validatedAtMs
      ) {
        recentConfirmed = { entry, completedAtMs: now() }
      }

      return entry
    }

    const runWrite = async (): Promise<CachedNavbarCategoryEntry> => {
      let writeResult: CachedNavbarCategoryEntry | void

      try {
        writeResult = await snapshotStore.write(entry)
      } catch {
        onEvent("navbar_categories_snapshot_persist_failed", {
          request_id: entry.requestId,
          trigger,
          error_kind: "storage_error",
        })
        throw new SnapshotPersistenceNavbarCategoriesError(entry.requestId)
      }

      const committed =
        writeResult && isValidCachedNavbarCategoryEntry(writeResult)
          ? (pickPreferredEntry(writeResult, entry) ?? entry)
          : entry

      if (committed.categories.length > 0) {
        hasSeenUsableCache = true
      }

      if (
        !recentConfirmed ||
        committed.validatedAtMs >= recentConfirmed.entry.validatedAtMs
      ) {
        recentConfirmed = { entry: committed, completedAtMs: now() }
      }

      return committed
    }

    const resultPromise = writeQueue.then(runWrite, runWrite)
    writeQueue = resultPromise.then(
      () => undefined,
      () => undefined,
    )

    return await resultPromise
  }

  const runUpstreamLoad = (
    trigger: "ssr_cache" | "tab_return_refresh",
    reuseRecentWindowMs: number,
  ): Promise<CachedNavbarCategoryEntry> => {
    if (inFlightLoad) {
      return inFlightLoad
    }

    const currentNow = now()
    if (
      reuseRecentWindowMs > 0 &&
      recentConfirmed &&
      currentNow - recentConfirmed.completedAtMs <= reuseRecentWindowMs &&
      currentNow < recentConfirmed.entry.expiresAtMs
    ) {
      return Promise.resolve(recentConfirmed.entry)
    }

    const executeLoad = async (): Promise<CachedNavbarCategoryEntry> => {
      const requestId = createRequestId()
      onEvent("navbar_categories_upstream_request_started", {
        request_id: requestId,
        trigger,
      })

      try {
        const { categories: rawCategories, pageCount } =
          await fetchAllNavbarCategories({
            listCategoryPage,
            pageSize,
            maxPages,
          })
        const { tree, excludedOrphanCount } = buildNavbarTree(rawCategories)

        if (tree.length === 0) {
          const emptyClassification = classifyEmpty({
            rawCount: rawCategories.length,
            excludedOrphanCount,
          })

          if (emptyClassification === "unclassified_empty") {
            onEvent("navbar_categories_upstream_empty_unclassified", {
              request_id: requestId,
              trigger,
              page_count: pageCount,
              raw_category_count: rawCategories.length,
              root_category_count: 0,
              excluded_orphan_count: excludedOrphanCount,
              has_usable_cache_hint: hasSeenUsableCache,
            })
            throw new UnclassifiedEmptyNavbarCategoriesError(requestId)
          }

          const validatedAtMs = now()
          const entry: CachedNavbarCategoryEntry = {
            categories: [],
            state: "authoritative_empty",
            validatedAtMs,
            expiresAtMs: validatedAtMs + ttlMs,
            requestId,
            committedBy: trigger,
          }

          onEvent("navbar_categories_upstream_request_succeeded", {
            request_id: requestId,
            trigger,
            page_count: pageCount,
            raw_category_count: rawCategories.length,
            root_category_count: 0,
            excluded_orphan_count: excludedOrphanCount,
            empty_classification: "authoritative_empty",
          })

          return await commitConfirmedEntry(entry, trigger)
        }

        const validatedAtMs = now()
        const entry: CachedNavbarCategoryEntry = {
          categories: tree,
          state: "populated",
          validatedAtMs,
          expiresAtMs: validatedAtMs + ttlMs,
          requestId,
          committedBy: trigger,
        }

        onEvent("navbar_categories_upstream_request_succeeded", {
          request_id: requestId,
          trigger,
          page_count: pageCount,
          raw_category_count: rawCategories.length,
          root_category_count: tree.length,
          excluded_orphan_count: excludedOrphanCount,
        })

        return await commitConfirmedEntry(entry, trigger)
      } catch (error) {
        if (
          isUnclassifiedEmptyError(error) ||
          isSnapshotPersistenceError(error)
        ) {
          throw error
        }

        const { statusCode, errorKind } = getSafeErrorMetadata(error)
        onEvent("navbar_categories_upstream_request_failed", {
          request_id: requestId,
          trigger,
          ...(statusCode !== undefined ? { status_code: statusCode } : {}),
          error_kind: errorKind,
        })

        // Keep the original failure out of Next's cache diagnostics: it can
        // contain upstream response details that must not leak from shared layout.
        throw new UpstreamNavbarCategoriesError(requestId)
      }
    }

    const loadPromise = executeLoad().finally(() => {
      if (inFlightLoad === loadPromise) {
        inFlightLoad = null
      }
    })

    inFlightLoad = loadPromise
    return loadPromise
  }

  const loadForCache = async (): Promise<CachedNavbarCategoryEntry> => {
    const storedEntry = pickPreferredEntry(
      recentConfirmed?.entry,
      await safeReadSnapshot(),
    )
    if (
      storedEntry &&
      storedEntry.committedBy === "tab_return_refresh" &&
      now() < storedEntry.expiresAtMs
    ) {
      if (storedEntry.categories.length > 0) {
        hasSeenUsableCache = true
      }
      if (
        !recentConfirmed ||
        storedEntry.validatedAtMs >= recentConfirmed.entry.validatedAtMs
      ) {
        recentConfirmed = { entry: storedEntry, completedAtMs: now() }
      }
      return storedEntry
    }

    return runUpstreamLoad("ssr_cache", recentCoalesceWindowMs)
  }

  const getAvailability = async (
    loadCached: () => Promise<CachedNavbarCategoryEntry>,
    renderMode: NavbarRenderMode = "runtime_server",
  ): Promise<NavbarCategoryAvailability> => {
    let cachedEntry: CachedNavbarCategoryEntry | null = null
    let loadError: unknown = null

    try {
      cachedEntry = await loadCached()
    } catch (error) {
      loadError = error
    }

    const storedEntry = pickPreferredEntry(
      recentConfirmed?.entry,
      await safeReadSnapshot(),
    )
    const entry = pickPreferredEntry(cachedEntry, storedEntry)

    if (entry) {
      if (entry.categories.length > 0) {
        hasSeenUsableCache = true
      }

      const currentNow = now()
      const isStale = currentNow >= entry.expiresAtMs

      if (
        !isStale &&
        (!recentConfirmed ||
          entry.validatedAtMs > recentConfirmed.entry.validatedAtMs)
      ) {
        recentConfirmed = { entry, completedAtMs: currentNow }
      }

      if (isStale) {
        onEvent("navbar_categories_stale_served", {
          request_id: entry.requestId,
          trigger: "ssr_cache",
          render_mode: renderMode,
          root_category_count: entry.categories.length,
          age_seconds: Math.max(
            0,
            Math.floor((currentNow - entry.validatedAtMs) / 1000),
          ),
        })
      }

      return {
        kind: "categories",
        categories: entry.categories,
        snapshot: toSnapshot(entry, isStale ? "stale" : "fresh", renderMode),
      }
    }

    const fallbackRequestId =
      getNavbarCategoryErrorRequestId(loadError) ?? createRequestId()

    if (isUnclassifiedEmptyError(loadError)) {
      onEvent("navbar_category_fallback_used", {
        request_id: fallbackRequestId,
        reason: "unclassified_empty_without_usable_cache",
        render_mode: renderMode,
      })

      return {
        kind: "unclassified_empty",
        categories: [],
        snapshot: {
          categories: [],
          state: "unclassified_empty",
          validatedAtMs: null,
          expiresAtMs: null,
          serverCacheState: "unclassified_empty",
          renderMode,
          requestId: fallbackRequestId,
        },
      }
    }

    if (isSnapshotPersistenceError(loadError)) {
      onEvent("navbar_category_fallback_used", {
        request_id: fallbackRequestId,
        reason: "snapshot_persistence_failure_without_usable_cache",
        render_mode: renderMode,
      })

      return {
        kind: "fallback",
        categories: [],
        snapshot: {
          categories: [],
          state: "cold_fallback",
          validatedAtMs: null,
          expiresAtMs: null,
          serverCacheState: "cold_fallback",
          renderMode,
          requestId: fallbackRequestId,
        },
      }
    }

    onEvent("navbar_category_fallback_used", {
      request_id: fallbackRequestId,
      reason: "upstream_failure_without_usable_cache",
      render_mode: renderMode,
    })

    return {
      kind: "fallback",
      categories: [],
      snapshot: {
        categories: [],
        state: "cold_fallback",
        validatedAtMs: null,
        expiresAtMs: null,
        serverCacheState: "cold_fallback",
        renderMode,
        requestId: fallbackRequestId,
      },
    }
  }

  const buildRefreshErrorResult = (
    error: unknown,
    source: "upstream" | "cache" = "upstream",
  ): NavbarCategoryRefreshResult => {
    const errorRequestId =
      getNavbarCategoryErrorRequestId(error) ?? createRequestId()

    if (isUnclassifiedEmptyError(error)) {
      onEvent("navbar_categories_refresh_completed", {
        request_id: errorRequestId,
        trigger: "tab_return_refresh",
        source: "upstream",
        outcome: "unclassified_empty",
      })

      return {
        status: 200,
        body: {
          status: "unclassified_empty",
          snapshot: null,
          source: "upstream",
          requestId: errorRequestId,
        },
        headers: buildRefreshHeaders({
          requestId: errorRequestId,
          status: "unclassified_empty",
        }),
      }
    }

    if (isSnapshotPersistenceError(error)) {
      onEvent("navbar_categories_refresh_completed", {
        request_id: errorRequestId,
        trigger: "tab_return_refresh",
        source,
        outcome: "persistence_failure",
      })

      return {
        status: 503,
        body: {
          status: "persistence_failure",
          snapshot: null,
          source,
          requestId: errorRequestId,
        },
        headers: buildRefreshHeaders({
          requestId: errorRequestId,
          status: "persistence_failure",
        }),
      }
    }

    onEvent("navbar_categories_refresh_completed", {
      request_id: errorRequestId,
      trigger: "tab_return_refresh",
      source: "upstream",
      outcome: "upstream_failure",
    })

    return {
      status: 503,
      body: {
        status: "upstream_failure",
        snapshot: null,
        source: "upstream",
        requestId: errorRequestId,
      },
      headers: buildRefreshHeaders({
        requestId: errorRequestId,
        status: "upstream_failure",
      }),
    }
  }

  const refresh = async (
    loadCached: () => Promise<CachedNavbarCategoryEntry>,
  ): Promise<NavbarCategoryRefreshResult> => {
    const currentNow = now()
    const storedEntry = pickPreferredEntry(
      recentConfirmed?.entry,
      await safeReadSnapshot(),
    )

    if (storedEntry && currentNow < storedEntry.expiresAtMs) {
      if (storedEntry.categories.length > 0) {
        hasSeenUsableCache = true
      }
      recentConfirmed = { entry: storedEntry, completedAtMs: currentNow }

      const status =
        storedEntry.state === "authoritative_empty"
          ? "authoritative_empty"
          : "fresh"

      onEvent("navbar_categories_refresh_completed", {
        request_id: storedEntry.requestId,
        trigger: "tab_return_refresh",
        source: "cache",
        outcome: status,
        root_category_count: storedEntry.categories.length,
      })

      return {
        status: 200,
        body: {
          status,
          snapshot: toSnapshot(storedEntry, "fresh", "runtime_server"),
          source: "cache",
          requestId: storedEntry.requestId,
        },
        headers: buildRefreshHeaders({
          requestId: storedEntry.requestId,
          status,
        }),
      }
    }

    let cached: CachedNavbarCategoryEntry
    try {
      cached = await loadCached()
    } catch (error) {
      return buildRefreshErrorResult(error, "upstream")
    }

    const postCacheNow = now()

    // If unstable_cache background revalidation or another writer committed a
    // newer durable snapshot while loadCached was awaiting, reuse it instead of
    // fetching twice.
    const postCacheDurable = pickPreferredEntry(
      recentConfirmed?.entry,
      await safeReadSnapshot(),
    )
    if (
      postCacheDurable &&
      postCacheNow < postCacheDurable.expiresAtMs &&
      postCacheDurable.validatedAtMs > cached.validatedAtMs
    ) {
      const wasRecentInMemory = Boolean(
        recentConfirmed &&
          postCacheDurable.requestId === recentConfirmed.entry.requestId,
      )
      if (postCacheDurable.categories.length > 0) {
        hasSeenUsableCache = true
      }
      recentConfirmed = { entry: postCacheDurable, completedAtMs: postCacheNow }

      const freshEntry = postCacheDurable
      const status =
        freshEntry.state === "authoritative_empty"
          ? "authoritative_empty"
          : "fresh"
      const source = wasRecentInMemory ? "upstream" : "cache"

      onEvent("navbar_categories_refresh_completed", {
        request_id: freshEntry.requestId,
        trigger: "tab_return_refresh",
        source,
        outcome: status,
        root_category_count: freshEntry.categories.length,
      })

      return {
        status: 200,
        body: {
          status,
          snapshot: toSnapshot(freshEntry, "fresh", "runtime_server"),
          source,
          requestId: freshEntry.requestId,
        },
        headers: buildRefreshHeaders({
          requestId: freshEntry.requestId,
          status,
        }),
      }
    }

    if (postCacheNow < cached.expiresAtMs && !inFlightLoad) {
      let committed: CachedNavbarCategoryEntry
      try {
        committed = await commitConfirmedEntry(cached, "tab_return_refresh")
      } catch (error) {
        return buildRefreshErrorResult(error, "cache")
      }

      const status =
        committed.state === "authoritative_empty"
          ? "authoritative_empty"
          : "fresh"

      onEvent("navbar_categories_refresh_completed", {
        request_id: committed.requestId,
        trigger: "tab_return_refresh",
        source: "cache",
        outcome: status,
        root_category_count: committed.categories.length,
      })

      return {
        status: 200,
        body: {
          status,
          snapshot: toSnapshot(committed, "fresh", "runtime_server"),
          source: "cache",
          requestId: committed.requestId,
        },
        headers: buildRefreshHeaders({
          requestId: committed.requestId,
          status,
        }),
      }
    }

    try {
      const freshEntry = await runUpstreamLoad("tab_return_refresh", 0)

      const status =
        freshEntry.state === "authoritative_empty"
          ? "authoritative_empty"
          : "fresh"

      onEvent("navbar_categories_refresh_completed", {
        request_id: freshEntry.requestId,
        trigger: "tab_return_refresh",
        source: "upstream",
        outcome: status,
        root_category_count: freshEntry.categories.length,
      })

      return {
        status: 200,
        body: {
          status,
          snapshot: toSnapshot(freshEntry, "fresh", "runtime_server"),
          source: "upstream",
          requestId: freshEntry.requestId,
        },
        headers: buildRefreshHeaders({
          requestId: freshEntry.requestId,
          status,
        }),
      }
    } catch (error) {
      return buildRefreshErrorResult(error, "upstream")
    }
  }

  return {
    loadForCache,
    getAvailability,
    refresh,
  }
}

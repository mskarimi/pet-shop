import { randomUUID } from "node:crypto"
import { EventEmitter } from "node:events"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  SEP_TERMINAL_DEFAULT_MAX_CONCURRENCY,
  SepGatewayError,
  sepTerminalMaxConcurrency,
} from "./jibimo-client"

export { SEP_TERMINAL_DEFAULT_MAX_CONCURRENCY, sepTerminalMaxConcurrency }

export type SepTerminalOperation = "request" | "inquire" | "verify"
export type SepTerminalPriority = "verify" | "callback" | "request" | "recheck" | "fallback" | "follow_up"
export type SepTerminalPurpose = "checkout" | "wallet_top_up" | "admin_recheck" | "follow_up"

export const SEP_TERMINAL_PRIORITY_ORDER: Record<SepTerminalPriority, number> = {
  verify: 0,
  callback: 1,
  request: 2,
  recheck: 2,
  fallback: 3,
  follow_up: 3,
}

export type SepTerminalRunRequest = {
  terminal: string
  operation: SepTerminalOperation
  priority: SepTerminalPriority
  deadlineAt: Date
  purpose?: SepTerminalPurpose
  waitBudgetMs?: number
  leaseTtlMs?: number
  beforeSend?: () => boolean | Promise<boolean>
}

export interface SepTerminalLimiter {
  run<T>(request: SepTerminalRunRequest, execute: () => Promise<T>): Promise<T>
}

export class SepTerminalDeferredError extends SepGatewayError {
  readonly deferred = true

  constructor(
    retryAfterMs: number,
    readonly deferReason: "terminal_capacity" | "terminal_backoff",
  ) {
    super("unknown", undefined, "temporary_outage", true, undefined, Math.max(0, Math.ceil(retryAfterMs)))
    this.name = "SepTerminalDeferredError"
  }
}

export class SepVerifyWindowElapsedError extends Error {
  constructor() {
    super("SEP Verify window elapsed before gateway dispatch")
    this.name = "SepVerifyWindowElapsedError"
  }
}

export type PgRawClient = {
  raw<T = { rows?: Record<string, unknown>[] }>(
    sql: string,
    bindings?: readonly unknown[],
  ): Promise<T>
}

export type PgConnectionLike = PgRawClient & {
  transaction<T>(operation: (trx: PgRawClient) => Promise<T>): Promise<T>
}

export type SepTerminalLimiterOptions = {
  maxConcurrency?: number
  defaultWaitBudgetMs?: number
  verifyWaitBudgetMs?: number
  leaseTtlMs?: number
  pollIntervalMs?: number
  default429BackoffMs?: number
  maxTerminalBackoffMs?: number
  clock?: () => Date
}

function normalizeLimiterOptions(options: SepTerminalLimiterOptions = {}) {
  return {
    maxConcurrency: options.maxConcurrency ?? sepTerminalMaxConcurrency(),
    defaultWaitBudgetMs: options.defaultWaitBudgetMs ?? 5_000,
    verifyWaitBudgetMs: options.verifyWaitBudgetMs ?? 15_000,
    leaseTtlMs: options.leaseTtlMs ?? 30_000,
    pollIntervalMs: options.pollIntervalMs ?? 25,
    default429BackoffMs: options.default429BackoffMs ?? 5_000,
    maxTerminalBackoffMs: options.maxTerminalBackoffMs ?? 300_000,
    clock: options.clock ?? (() => new Date()),
  }
}

function sleepWithEmitter(emitter: EventEmitter, eventName: string, ms: number) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      emitter.off(eventName, wake)
      resolve()
    }, Math.max(1, ms))
    const wake = () => {
      clearTimeout(timer)
      emitter.off(eventName, wake)
      resolve()
    }
    emitter.once(eventName, wake)
  })
}

function backoffMsForError(error: unknown, default429BackoffMs: number, maxTerminalBackoffMs: number): number | null {
  if (!(error instanceof SepGatewayError)) return null
  if (error.status !== 429 && !(error.status === 503 && error.retryAfterMs > 0)) return null
  const requested = error.retryAfterMs > 0 ? error.retryAfterMs : default429BackoffMs
  return Math.max(1_000, Math.min(requested, maxTerminalBackoffMs))
}

export function createPostgresSepTerminalLimiter(
  pg: PgConnectionLike,
  options: SepTerminalLimiterOptions = {},
): SepTerminalLimiter {
  const cfg = normalizeLimiterOptions(options)
  const emitter = new EventEmitter()
  emitter.setMaxListeners(0)

  const wakeEvent = (terminal: string) => `release:${terminal}`

  type AcquireDecision =
    | { status: "acquired" }
    | { status: "wait"; sleepMs: number }
    | { status: "defer"; deferReason: "terminal_capacity" | "terminal_backoff"; retryAfterMs: number }

  return {
    async run<T>(request: SepTerminalRunRequest, execute: () => Promise<T>): Promise<T> {
      const leaseId = randomUUID()
      const startNow = cfg.clock()
      const waitBudgetMs = Math.max(
        0,
        request.waitBudgetMs ?? (request.operation === "verify" ? cfg.verifyWaitBudgetMs : cfg.defaultWaitBudgetMs),
      )
      const waitDeadlineMs = startNow.getTime() + waitBudgetMs
      const leaseTtlMs = Math.max(1_000, request.leaseTtlMs ?? cfg.leaseTtlMs)
      const priority = SEP_TERMINAL_PRIORITY_ORDER[request.priority]
      const purpose = request.purpose ?? "checkout"
      const deadlineIso = request.deadlineAt.toISOString()
      let inserted = false

      while (true) {
        const decision = await pg.transaction<AcquireDecision>(async (trx) => {
          const current = cfg.clock()
          const currentMs = current.getTime()
          const currentIso = current.toISOString()

          await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?))", [`sep_terminal:${request.terminal}`])
          await trx.raw(
            "DELETE FROM sep_terminal_lease WHERE terminal_code = ? AND expires_at <= ?",
            [request.terminal, currentIso],
          )

          const backoffRes = await trx.raw<{ rows?: { backoff_until?: string | Date }[] }>(
            "SELECT backoff_until FROM sep_terminal_backoff WHERE terminal_code = ?",
            [request.terminal],
          )
          const rawBackoff = backoffRes.rows?.[0]?.backoff_until
          const backoffMs = rawBackoff instanceof Date
            ? rawBackoff.getTime()
            : typeof rawBackoff === "string"
              ? Date.parse(rawBackoff)
              : NaN
          if (Number.isFinite(backoffMs) && backoffMs > currentMs) {
            const remainingBackoffMs = backoffMs - currentMs
            const remainingWaitMs = Math.max(0, waitDeadlineMs - currentMs)
            const verifyMissesDeadline = request.operation === "verify" && backoffMs >= request.deadlineAt.getTime()
            if (verifyMissesDeadline || remainingWaitMs <= 0 || remainingBackoffMs > remainingWaitMs) {
              if (inserted) {
                await trx.raw("DELETE FROM sep_terminal_lease WHERE id = ?", [leaseId])
              }
              return { status: "defer", deferReason: "terminal_backoff", retryAfterMs: remainingBackoffMs }
            }
            return { status: "wait", sleepMs: Math.min(remainingBackoffMs, cfg.pollIntervalMs, remainingWaitMs) }
          }

          if (!inserted) {
            const queuedExpiresIso = new Date(waitDeadlineMs + leaseTtlMs).toISOString()
            await trx.raw(
              "INSERT INTO sep_terminal_lease (id, terminal_code, operation, purpose, priority, deadline_at, state, expires_at, created_at) " +
              "VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?) ON CONFLICT (id) DO NOTHING",
              [leaseId, request.terminal, request.operation, purpose, priority, deadlineIso, queuedExpiresIso, currentIso],
            )
            inserted = true
          }

          const activeRes = await trx.raw<{ rows?: { active_count?: number | string }[] }>(
            "SELECT COUNT(*)::int AS active_count FROM sep_terminal_lease WHERE terminal_code = ? AND state = 'active' AND expires_at > ?",
            [request.terminal, currentIso],
          )
          const activeCount = Number(activeRes.rows?.[0]?.active_count ?? 0)
          if (activeCount < cfg.maxConcurrency) {
            const slotsAvailable = cfg.maxConcurrency - activeCount
            const topRes = await trx.raw<{ rows?: { id?: string }[] }>(
              "SELECT id FROM sep_terminal_lease " +
              "WHERE terminal_code = ? AND state = 'queued' AND expires_at > ? " +
              "ORDER BY priority ASC, deadline_at ASC, created_at ASC, id ASC LIMIT ?",
              [request.terminal, currentIso, slotsAvailable],
            )
            const promoted = (topRes.rows ?? []).some((row) => row.id === leaseId)
            if (promoted) {
              const activeExpiresIso = new Date(currentMs + leaseTtlMs).toISOString()
              await trx.raw(
                "UPDATE sep_terminal_lease SET state = 'active', acquired_at = ?, expires_at = ? WHERE id = ?",
                [currentIso, activeExpiresIso, leaseId],
              )
              return { status: "acquired" }
            }
          }

          if (currentMs >= waitDeadlineMs) {
            await trx.raw("DELETE FROM sep_terminal_lease WHERE id = ?", [leaseId])
            return {
              status: "defer",
              deferReason: "terminal_capacity",
              retryAfterMs: Math.max(1_000, waitBudgetMs || cfg.default429BackoffMs),
            }
          }
          return {
            status: "wait",
            sleepMs: Math.min(cfg.pollIntervalMs, Math.max(1, waitDeadlineMs - currentMs)),
          }
        })

        if (decision.status === "acquired") break
        if (decision.status === "defer") {
          throw new SepTerminalDeferredError(decision.retryAfterMs, decision.deferReason)
        }
        await sleepWithEmitter(emitter, wakeEvent(request.terminal), decision.sleepMs)
      }

      try {
        if (request.beforeSend && !(await request.beforeSend())) {
          throw new SepVerifyWindowElapsedError()
        }
        return await execute()
      } catch (error) {
        const penaltyMs = backoffMsForError(error, cfg.default429BackoffMs, cfg.maxTerminalBackoffMs)
        if (penaltyMs !== null) {
          const updatedAt = cfg.clock()
          const backoffUntil = new Date(updatedAt.getTime() + penaltyMs)
          await pg.transaction(async (trx) => {
            await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?))", [`sep_terminal:${request.terminal}`])
            await trx.raw(
              "INSERT INTO sep_terminal_backoff (terminal_code, backoff_until, reason, updated_at) " +
              "VALUES (?, ?, ?, ?) " +
              "ON CONFLICT (terminal_code) DO UPDATE SET " +
              "backoff_until = GREATEST(sep_terminal_backoff.backoff_until, EXCLUDED.backoff_until), " +
              "reason = EXCLUDED.reason, updated_at = EXCLUDED.updated_at",
              [request.terminal, backoffUntil.toISOString(), `http_${(error as SepGatewayError).status}`, updatedAt.toISOString()],
            )
          }).catch(() => undefined)
        }
        throw error
      } finally {
        await pg.raw("DELETE FROM sep_terminal_lease WHERE id = ?", [leaseId]).catch(() => undefined)
        emitter.emit(wakeEvent(request.terminal))
      }
    },
  }
}

export function createInMemorySepTerminalLimiter(options: SepTerminalLimiterOptions = {}): SepTerminalLimiter {
  const cfg = normalizeLimiterOptions(options)
  type Entry = {
    id: string
    priority: number
    deadlineMs: number
    createdSeq: number
    wake: () => void
  }
  const terminals = new Map<string, {
    active: number
    backoffUntilMs: number
    backoffTimer?: ReturnType<typeof setTimeout>
    seq: number
    queue: Entry[]
  }>()

  const getState = (terminal: string) => {
    let entry = terminals.get(terminal)
    if (!entry) {
      entry = { active: 0, backoffUntilMs: 0, seq: 0, queue: [] }
      terminals.set(terminal, entry)
    }
    return entry
  }

  const dispatch = (terminal: string) => {
    const state = getState(terminal)
    const nowMs = cfg.clock().getTime()
    if (state.backoffUntilMs > nowMs) {
      if (!state.backoffTimer) {
        state.backoffTimer = setTimeout(() => {
          state.backoffTimer = undefined
          dispatch(terminal)
        }, state.backoffUntilMs - nowMs + 1)
      }
      return
    }
    state.queue.sort((a, b) => a.priority - b.priority || a.deadlineMs - b.deadlineMs || a.createdSeq - b.createdSeq)
    while (state.active < cfg.maxConcurrency && state.queue.length > 0) {
      const next = state.queue.shift()!
      state.active++
      next.wake()
    }
  }

  return {
    async run<T>(request: SepTerminalRunRequest, execute: () => Promise<T>): Promise<T> {
      const state = getState(request.terminal)
      const nowMs = cfg.clock().getTime()
      const waitBudgetMs = Math.max(
        0,
        request.waitBudgetMs ?? (request.operation === "verify" ? cfg.verifyWaitBudgetMs : cfg.defaultWaitBudgetMs),
      )
      const waitDeadlineMs = nowMs + waitBudgetMs

      if (state.backoffUntilMs > nowMs) {
        const remainingMs = state.backoffUntilMs - nowMs
        if (
          (request.operation === "verify" && state.backoffUntilMs >= request.deadlineAt.getTime()) ||
          remainingMs > waitBudgetMs
        ) {
          throw new SepTerminalDeferredError(remainingMs, "terminal_backoff")
        }
      }

      const id = randomUUID()
      const priority = SEP_TERMINAL_PRIORITY_ORDER[request.priority]
      const deadlineMs = request.deadlineAt.getTime()

      await new Promise<void>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const entry: Entry = {
          id,
          priority,
          deadlineMs,
          createdSeq: ++state.seq,
          wake: () => {
            if (timer) clearTimeout(timer)
            resolve()
          },
        }
        state.queue.push(entry)

        const remainingWaitMs = Math.max(0, waitDeadlineMs - cfg.clock().getTime())
        timer = setTimeout(() => {
          const index = state.queue.findIndex((item) => item.id === id)
          if (index >= 0) {
            state.queue.splice(index, 1)
            const currentNow = cfg.clock().getTime()
            if (state.backoffUntilMs > currentNow) {
              reject(new SepTerminalDeferredError(state.backoffUntilMs - currentNow, "terminal_backoff"))
            } else {
              reject(new SepTerminalDeferredError(Math.max(1_000, waitBudgetMs || cfg.default429BackoffMs), "terminal_capacity"))
            }
          }
        }, remainingWaitMs + 1)

        dispatch(request.terminal)
      })

      try {
        if (request.beforeSend && !(await request.beforeSend())) {
          throw new SepVerifyWindowElapsedError()
        }
        return await execute()
      } catch (error) {
        const penaltyMs = backoffMsForError(error, cfg.default429BackoffMs, cfg.maxTerminalBackoffMs)
        if (penaltyMs !== null) {
          state.backoffUntilMs = Math.max(state.backoffUntilMs, cfg.clock().getTime() + penaltyMs)
        }
        throw error
      } finally {
        state.active = Math.max(0, state.active - 1)
        dispatch(request.terminal)
      }
    },
  }
}

export function resolveSepTerminalLimiter(
  container: MedusaContainer,
  options?: SepTerminalLimiterOptions,
): SepTerminalLimiter {
  const pg = container.resolve<PgConnectionLike>(ContainerRegistrationKeys.PG_CONNECTION)
  return createPostgresSepTerminalLimiter(pg, options)
}

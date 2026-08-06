"use strict"

const runtimeSymbol = Symbol.for("pawsland.medusa.migration.trace.runtime")

if (!globalThis[runtimeSymbol]) {
  const started = process.hrtime.bigint()
  const allowedFields = new Set([
    "phase",
    "moduleKey",
    "resolver",
    "linkIndex",
    "functionName",
    "resultCount",
    "resultType",
    "schemaLength",
    "typeCount",
    "serviceConfigCount",
    "concurrency",
    "patchedMethods",
    "handleTypes",
    "errorName",
  ])

  const safeIdentifier = (value, fallback = "unknown") => {
    const normalized = String(value ?? "")
      .replace(/[^A-Za-z0-9_$@./\\:-]/g, "_")
      .slice(0, 160)
    return normalized || fallback
  }

  const safeType = (value) => {
    const type = typeof value
    if (value === null) return "null"
    if (Array.isArray(value)) return "array"
    if (type === "object" && value?.constructor?.name) {
      return safeIdentifier(value.constructor.name)
    }
    return safeIdentifier(type)
  }

  const safeEvent = (event) => {
    const result = {}
    for (const [key, value] of Object.entries(event ?? {})) {
      if (!allowedFields.has(key) || value === undefined) continue
      if (typeof value === "number" || typeof value === "boolean") {
        result[key] = value
      } else if (key === "handleTypes" && Array.isArray(value)) {
        result[key] = value.slice(0, 32).map((entry) => safeIdentifier(entry))
      } else {
        result[key] = safeIdentifier(value)
      }
    }
    return result
  }

  const runtime = {
    emit(event) {
      const safe = {
        timestamp: new Date().toISOString(),
        elapsedMs: Number((process.hrtime.bigint() - started) / 1000000n),
        pid: process.pid,
        ...safeEvent(event),
      }
      try {
        process.stderr.write(`${JSON.stringify(safe)}\n`)
      } catch {
        // Diagnostic output must never replace an upstream result or error.
      }
    },

    startHeartbeat(context) {
      const timer = setInterval(() => runtime.emit({
        phase: `${safeIdentifier(context?.phase)}:heartbeat`,
        moduleKey: context?.moduleKey,
        resolver: context?.resolver,
        linkIndex: context?.linkIndex,
        functionName: context?.functionName,
      }), 30_000)
      timer.unref?.()
      return timer
    },

    stopHeartbeat(timer) {
      if (timer) clearInterval(timer)
    },

    sanitizeError(error) {
      return { errorName: safeIdentifier(error?.name || "Error") }
    },

    isEnabled() {
      return true
    },

    async traceAsync(phase, context, operation, resultMetadata) {
      const heartbeat = runtime.startHeartbeat({ phase, ...context })
      runtime.emit({ phase: `${phase}:begin`, ...context })
      try {
        const result = await operation()
        let metadata = {}
        try {
          metadata = typeof resultMetadata === "function" ? resultMetadata(result) : {}
        } catch {}
        runtime.emit({
          phase: `${phase}:end`,
          ...context,
          ...metadata,
        })
        return result
      } catch (error) {
        runtime.emit({ phase: `${phase}:error`, ...context, ...runtime.sanitizeError(error) })
        throw error
      } finally {
        runtime.stopHeartbeat(heartbeat)
      }
    },

    traceSync(phase, context, operation, resultMetadata) {
      runtime.emit({ phase: `${phase}:begin`, ...context })
      try {
        const result = operation()
        let metadata = {}
        try {
          metadata = typeof resultMetadata === "function" ? resultMetadata(result) : {}
        } catch {}
        runtime.emit({
          phase: `${phase}:end`,
          ...context,
          ...metadata,
        })
        return result
      } catch (error) {
        runtime.emit({ phase: `${phase}:error`, ...context, ...runtime.sanitizeError(error) })
        throw error
      }
    },

    observeMaybePromise(phase, context, operation) {
      runtime.emit({ phase: `${phase}:begin`, ...context })
      let result
      try {
        result = operation()
      } catch (error) {
        runtime.emit({ phase: `${phase}:error`, ...context, ...runtime.sanitizeError(error) })
        throw error
      }

      if (!result || typeof result.then !== "function") {
        runtime.emit({
          phase: `${phase}:end`,
          ...context,
          resultCount: Array.isArray(result) ? result.length : undefined,
          resultType: safeType(result),
        })
        return result
      }

      const heartbeat = runtime.startHeartbeat({ phase, ...context })
      const finish = (event) => {
        runtime.emit(event)
        runtime.stopHeartbeat(heartbeat)
      }
      try {
        result.then(
          (value) => finish({
            phase: `${phase}:end`,
            ...context,
            resultCount: Array.isArray(value) ? value.length : undefined,
            resultType: safeType(value),
          }),
          (error) => finish({
            phase: `${phase}:error`,
            ...context,
            ...runtime.sanitizeError(error),
          }),
        )
      } catch (error) {
        finish({ phase: `${phase}:error`, ...context, ...runtime.sanitizeError(error) })
      }
      return result
    },

    activeHandleSummary() {
      const counts = new Map()
      for (const handle of process._getActiveHandles?.() ?? []) {
        const name = safeIdentifier(handle?.constructor?.name || "unknown")
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
      return [...counts.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, count]) => `${name}:${count}`)
    },
  }

  globalThis[runtimeSymbol] = runtime
  runtime.emit({ phase: "trace-runtime-initialized" })

  const emitHandleSummary = (phase) => runtime.emit({
    phase,
    handleTypes: runtime.activeHandleSummary(),
  })
  process.on("SIGUSR2", () => emitHandleSummary("active-handle-summary"))
  process.once("beforeExit", () => emitHandleSummary("active-handle-summary-before-exit"))
  for (const signal of ["SIGTERM", "SIGINT"]) {
    const handler = () => {
      emitHandleSummary("active-handle-summary-termination")
      process.removeListener(signal, handler)
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
    }
    process.prependListener(signal, handler)
  }
}

module.exports = globalThis[runtimeSymbol]

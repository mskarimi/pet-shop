"use strict"

const fs = require("node:fs")
const path = require("node:path")
const runtime = require("/opt/petshop-debug/medusa-migration-trace-runtime.cjs")

const patchGuard = Symbol.for("pawsland.medusa.migration.trace.preload.patch")

function safeContext(args) {
  const input = args?.[0]
  const moduleKey = input?.moduleKey || input?.moduleName
  const resolverPath = input?.modulePath || input?.resolutionPath
  return {
    moduleKey: moduleKey ? String(moduleKey).slice(0, 120) : undefined,
    resolver: resolverPath ? path.basename(String(resolverPath)).slice(0, 120) : undefined,
  }
}

function patchAsyncMethod(target, methodName, phase) {
  const original = target?.[methodName]
  if (typeof original !== "function" || original[patchGuard]) return false

  async function tracedMethod(...args) {
    const context = safeContext(args)
    return await runtime.traceAsync(
      phase,
      context,
      () => original.apply(this, args),
      (result) => ({ resultCount: Array.isArray(result) ? result.length : undefined }),
    )
  }

  Object.defineProperty(tracedMethod, patchGuard, { value: true })
  target[methodName] = tracedMethod
  return true
}

try {
  const storeRoot = "/workspace/node_modules/.pnpm"
  const modulesSdkDirectory = fs.readdirSync(storeRoot)
    .find((entry) => entry.startsWith("@medusajs+modules-sdk@2.16.0_"))
  if (!modulesSdkDirectory) throw new Error("pinned modules-sdk unavailable")

  const { MedusaModule } = require(
    `${storeRoot}/${modulesSdkDirectory}/node_modules/@medusajs/modules-sdk`,
  )
  const patchedMethods = [
    patchAsyncMethod(MedusaModule, "bootstrapAll", "bootstrap-all"),
  ].filter(Boolean).length

  runtime.emit({ phase: "trace-preload-ready", patchedMethods })
} catch (error) {
  runtime.emit({ phase: "trace-preload-error", ...runtime.sanitizeError(error) })
  throw error
}

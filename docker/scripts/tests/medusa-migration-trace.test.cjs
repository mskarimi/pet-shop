"use strict"

const assert = require("node:assert/strict")
const path = require("node:path")

const runtimePath = path.resolve(__dirname, "../medusa-migration-trace-runtime.cjs")
const runtimeSymbol = Symbol.for("pawsland.medusa.migration.trace.runtime")
const output = []
const activeTimers = new Set()
const originalSetInterval = global.setInterval
const originalClearInterval = global.clearInterval
const originalWrite = process.stderr.write

global.setInterval = (callback, milliseconds) => {
  assert.equal(milliseconds, 30_000)
  const timer = {
    callback,
    referenced: true,
    unref() { this.referenced = false },
    hasRef() { return this.referenced },
  }
  activeTimers.add(timer)
  return timer
}
global.clearInterval = (timer) => activeTimers.delete(timer)
process.stderr.write = (chunk) => { output.push(String(chunk)); return true }

async function flush() {
  await new Promise((resolve) => setImmediate(resolve))
}

async function main() {
  process.env.DATABASE_URL = "postgres://fake-user:fake-db-secret@example.invalid/db"
  process.env.REDIS_URL = "redis://:fake-redis-secret@example.invalid:6379"
  process.env.MINIO_SECRET = "fake-minio-secret"
  process.env.JWT_SECRET = "fake-jwt-secret"
  process.env.API_TOKEN = "fake-api-token"

  const runtime = require(runtimePath)
  assert.equal(runtime, require(runtimePath), "runtime must initialize once")
  assert.equal(runtime, globalThis[runtimeSymbol])

  const directTimer = runtime.startHeartbeat({ phase: "fixture", moduleKey: "safe-module" })
  assert.equal(directTimer.hasRef(), false, "heartbeat must not hold the process open")
  runtime.stopHeartbeat(directTimer)

  const syncResult = runtime.observeMaybePromise(
    "custom-link-evaluate",
    { linkIndex: 1, functionName: "syncLink" },
    () => [{ ok: true }],
  )
  assert.deepEqual(syncResult, [{ ok: true }])

  const asyncResult = Promise.resolve("async-ok")
  assert.equal(runtime.observeMaybePromise(
    "custom-link-evaluate",
    { linkIndex: 2, functionName: "asyncLink" },
    () => asyncResult,
  ), asyncResult, "promise identity must be preserved")
  assert.equal(await asyncResult, "async-ok")
  await flush()

  let resolveHanging
  const hanging = new Promise((resolve) => { resolveHanging = resolve })
  assert.equal(runtime.observeMaybePromise(
    "custom-link-evaluate",
    { linkIndex: 3, functionName: "hangingLink" },
    () => hanging,
  ), hanging)
  const hangingTimer = [...activeTimers].at(-1)
  assert.ok(hangingTimer, "hanging Promise must own a heartbeat")
  hangingTimer.callback()
  resolveHanging("released")
  await hanging
  await flush()

  const expectedError = new Error("fake-api-token")
  assert.throws(
    () => runtime.observeMaybePromise(
      "custom-link-evaluate",
      { linkIndex: 4, functionName: "throwingLink" },
      () => { throw expectedError },
    ),
    (error) => error === expectedError,
  )
  await assert.rejects(
    runtime.traceAsync("migration-executor", {}, async () => { throw expectedError }),
    (error) => error === expectedError,
  )

  runtime.emit({
    phase: "secret-fixture",
    options: process.env,
    errorMessage: process.env.API_TOKEN,
  })
  await flush()

  const lines = output.join("").trim().split("\n").filter(Boolean)
  const events = lines.map((line) => JSON.parse(line))
  assert.equal(
    events.filter((event) => event.phase === "trace-runtime-initialized").length,
    1,
    "runtime initialization marker must occur exactly once",
  )
  assert.ok(events.some((event) => event.phase === "custom-link-evaluate:begin" && event.linkIndex === 1))
  assert.ok(events.some((event) => event.phase === "custom-link-evaluate:end" && event.resultCount === 1))
  assert.ok(events.some((event) => event.phase === "custom-link-evaluate:end" && event.linkIndex === 2))
  assert.ok(events.some((event) => event.phase === "custom-link-evaluate:heartbeat" && event.linkIndex === 3))
  assert.ok(events.some((event) => event.phase === "custom-link-evaluate:error" && event.linkIndex === 4))
  assert.ok(events.some((event) => event.phase === "migration-executor:error"))
  assert.equal(activeTimers.size, 0, "all test heartbeats must be cleared")

  const serialized = lines.join("\n")
  for (const secret of [
    "fake-db-secret",
    "fake-redis-secret",
    "fake-minio-secret",
    "fake-jwt-secret",
    "fake-api-token",
  ]) {
    assert.equal(serialized.includes(secret), false, `trace leaked ${secret}`)
  }
}

main().then(() => {
  process.stderr.write = originalWrite
  global.setInterval = originalSetInterval
  global.clearInterval = originalClearInterval
  process.stdout.write("medusa-migration-trace runtime tests: pass\n")
}, (error) => {
  process.stderr.write = originalWrite
  global.setInterval = originalSetInterval
  global.clearInterval = originalClearInterval
  console.error(error)
  process.exitCode = 1
})

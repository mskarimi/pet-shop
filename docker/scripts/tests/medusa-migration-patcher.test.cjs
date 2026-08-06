"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const vm = require("node:vm")

const patcher = require("../patch-medusa-migration-debug.cjs")
const traceSymbol = Symbol.for("pawsland.medusa.migration.trace.runtime")
const storeRoot = path.resolve(__dirname, "../../../node_modules/.pnpm")

function findVendorFile(packagePrefix, suffix) {
  const directory = fs.readdirSync(storeRoot)
    .find((entry) => entry.startsWith(packagePrefix))
  assert.ok(directory, `${packagePrefix} vendor directory is required`)
  const target = path.join(storeRoot, directory, suffix)
  assert.ok(fs.existsSync(target), `${target} is required`)
  return target
}

const medusaModuleOriginalPath = findVendorFile(
  "@medusajs+modules-sdk@2.16.0_",
  "node_modules/@medusajs/modules-sdk/dist/medusa-module.js",
)
const medusaAppOriginalPath = path.join(path.dirname(medusaModuleOriginalPath), "medusa-app.js")
const frameworkOriginalPath = findVendorFile(
  "@medusajs+framework@2.16.0_",
  "node_modules/@medusajs/framework/dist/medusa-app-loader.js",
)
const originalMedusaApp = fs.readFileSync(medusaAppOriginalPath, "utf8")
const patchedMedusaApp = patcher.patchMedusaApp(originalMedusaApp)

function traceRuntime(events) {
  return {
    emit(event) { events.push({ ...event }) },
    startHeartbeat() { return {} },
    stopHeartbeat() {},
    sanitizeError(error) { return { errorName: error?.name || "Error" } },
    async traceAsync(phase, context, operation, resultMetadata) {
      events.push({ phase: `${phase}:begin`, ...context })
      try {
        const result = await operation()
        events.push({
          phase: `${phase}:end`,
          ...context,
          ...(resultMetadata?.(result) ?? {}),
        })
        return result
      } catch (error) {
        events.push({ phase: `${phase}:error`, ...context, errorName: error.name })
        throw error
      }
    },
    traceSync(phase, context, operation, resultMetadata) {
      events.push({ phase: `${phase}:begin`, ...context })
      try {
        const result = operation()
        events.push({
          phase: `${phase}:end`,
          ...context,
          ...(resultMetadata?.(result) ?? {}),
        })
        return result
      } catch (error) {
        events.push({ phase: `${phase}:error`, ...context, errorName: error.name })
        throw error
      }
    },
    observeMaybePromise(phase, context, operation) {
      events.push({ phase: `${phase}:begin`, ...context })
      let result
      try {
        result = operation()
      } catch (error) {
        events.push({ phase: `${phase}:error`, ...context, errorName: error.name })
        throw error
      }
      if (!result || typeof result.then !== "function") {
        events.push({ phase: `${phase}:end`, ...context })
        return result
      }
      void result.then(
        () => events.push({ phase: `${phase}:end`, ...context }),
        (error) => events.push({ phase: `${phase}:error`, ...context, errorName: error.name }),
      )
      return result
    },
  }
}

function evaluateMedusaApp(controls = {}, withRuntime = true) {
  const events = []
  const customLinks = controls.customLinks ?? []
  const joinerConfigs = controls.joinerConfigs ?? []
  const container = {
    register() {},
    dispose: async () => {},
    resolve(key) {
      if (key === "configModule") return { featureFlags: {} }
      if (key === "logger") return { info() {}, warn() {}, error() {} }
      return undefined
    },
  }
  const MedusaModule = {
    async bootstrapAll(moduleOptions) {
      return moduleOptions.map(({ moduleKey }) => ({
        [moduleKey]: { __definition: { key: moduleKey } },
      }))
    },
    getCustomLinks: () => customLinks,
    getAllJoinerConfigs: () => joinerConfigs,
    getModuleResolutions: () => controls.moduleResolution,
    migrateUp: controls.migrateUp ?? (async () => []),
    migrateDown: async () => [],
    migrateGenerate: async () => [],
    clearInstances() {},
    onApplicationShutdown: async () => {},
    onApplicationPrepareShutdown: async () => {},
    onApplicationStart: async () => {},
    setJoinerConfig() {},
  }
  const defaultResources = {
    initialize: controls.initialize ?? (async () => ({ initialized: true })),
    getMigrationPlanner: () => ({ planner: true }),
  }
  let defaultImportCount = 0
  const utils = {
    MODULE_PACKAGE_NAMES: { link: "@medusajs/link" },
    Modules: { LINK: "link", EVENT_BUS: "eventBus", INDEX: "index" },
    ContainerRegistrationKeys: {
      CONFIG_MODULE: "configModule",
      LOGGER: "logger",
      PG_CONNECTION: "pgConnection",
    },
    createMedusaContainer: () => container,
    discoverFeatureFlagsFromDir: async () => [],
    registerFeatureFlag() {},
    FeatureFlag: {},
    isObject: (value) => value !== null && typeof value === "object",
    isString: (value) => typeof value === "string",
    promiseAll: Promise.all.bind(Promise),
    dynamicImport: controls.dynamicImport ?? (async () => ++defaultImportCount === 1
      ? { discoveryPath: "/safe/link-discovery.js" }
      : { default: defaultResources }),
    ModulesSdkUtils: {
      loadDatabaseConfig: () => ({}),
      createPgConnection: controls.createPgConnection ?? (() => ({
        transaction: controls.transaction ?? (async (callback) => callback({
          raw: controls.advisoryLock ?? (async () => undefined),
        })),
        destroy: async () => {},
      })),
    },
    GraphQLUtils: {
      cleanGraphQLSchema: () => ({ schema: "type Query { ok: Boolean }", notFound: [] }),
      mergeTypeDefs: (schema) => schema,
      makeExecutableSchema: () => ({ getTypeMap: () => ({ Query: {} }) }),
    },
    MedusaError: class MedusaError extends Error {},
    executeWithConcurrency: async (tasks) => Promise.allSettled(tasks.map((task) => task())),
  }
  utils.MedusaError.Types = { UNKNOWN_MODULES: "unknown_modules" }
  utils.MedusaError.Codes = { UNKNOWN_MODULES: "unknown_modules" }

  class RemoteQuery {}
  class Link {}
  const moduleObject = { exports: {} }
  const context = {
    console: { warn() {}, log() {}, error() {} },
    exports: moduleObject.exports,
    module: moduleObject,
    process,
    require(request) {
      const modules = {
        "@medusajs/deps/awilix": { asValue: (value) => value },
        "@medusajs/utils": utils,
        "./link": { Link },
        "./medusa-module": { MedusaModule },
        "./remote-query": { RemoteQuery, createQuery: () => (() => undefined) },
        "./types": { MODULE_SCOPE: { INTERNAL: "internal", EXTERNAL: "external" } },
      }
      if (!(request in modules)) throw new Error(`unexpected require ${request}`)
      return modules[request]
    },
  }
  if (withRuntime) context[traceSymbol] = traceRuntime(events)
  vm.runInNewContext(patchedMedusaApp, context, { filename: "medusa-app.js" })
  return { events, exports: moduleObject.exports }
}

async function waitTurn() {
  await new Promise((resolve) => setImmediate(resolve))
}

async function testPatcherGuards() {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "medusa-trace-patcher-"))
  try {
    const pnpmRoot = path.join(temporaryRoot, "node_modules/.pnpm")
    const moduleTarget = path.join(
      pnpmRoot,
      "@medusajs+modules-sdk@2.16.0_fixture/node_modules/@medusajs/modules-sdk/dist/medusa-module.js",
    )
    const appTarget = path.join(path.dirname(moduleTarget), "medusa-app.js")
    const frameworkTarget = path.join(
      pnpmRoot,
      "@medusajs+framework@2.16.0_fixture/node_modules/@medusajs/framework/dist/medusa-app-loader.js",
    )
    for (const target of [moduleTarget, appTarget, frameworkTarget]) {
      fs.mkdirSync(path.dirname(target), { recursive: true })
    }
    fs.copyFileSync(medusaModuleOriginalPath, moduleTarget)
    fs.copyFileSync(medusaAppOriginalPath, appTarget)
    fs.copyFileSync(frameworkOriginalPath, frameworkTarget)

    const reports = patcher.run(moduleTarget)
    assert.equal(reports.length, 3)
    for (const report of reports) {
      assert.equal(report.originalChecksum, patcher.ORIGINAL_CHECKSUMS[report.file])
      assert.match(report.patchedChecksum, /^[a-f0-9]{64}$/)
    }
    assert.throws(
      () => patcher.run(moduleTarget),
      /already modified or unknown instrumented vendor file/,
    )
    for (const target of [moduleTarget, appTarget, frameworkTarget]) {
      const source = fs.readFileSync(target, "utf8")
      assert.ok(source.includes('Symbol.for("pawsland.medusa.migration.trace.runtime")'))
      assert.doesNotMatch(source, /require\s*\([^)]*(?:medusa-migration-trace|petshop-debug)/)
      new vm.Script(source)
    }

    const anchorBroken = originalMedusaApp.replace(
      "async function initializeLinks",
      "async function initializeLinksChanged",
    )
    assert.throws(
      () => patcher.patchMedusaApp(anchorBroken),
      /initializeLinks begin: expected one insertion anchor, found 0/,
    )
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
}

async function testCustomLinks() {
  const syncLink = () => [{ readOnly: true }]
  const syncFixture = evaluateMedusaApp({ customLinks: [syncLink] })
  await syncFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  assert.ok(syncFixture.events.some((event) => event.phase === "custom-link-evaluate:end"))

  const asyncValue = Promise.resolve([{ readOnly: true }])
  const asyncLink = () => asyncValue
  const asyncFixture = evaluateMedusaApp({ customLinks: [asyncLink] })
  await asyncFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  await asyncValue
  await waitTurn()
  assert.ok(asyncFixture.events.some((event) => event.phase === "custom-link-evaluate:end"))

  const expectedError = new Error("custom link failed")
  const throwingFixture = evaluateMedusaApp({
    customLinks: [function throwingLink() { throw expectedError }],
  })
  await assert.rejects(
    throwingFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] }),
    (error) => error === expectedError,
  )
  assert.equal(throwingFixture.events.at(-1).phase, "medusa-app:error")
}

async function testInitializeLinks() {
  const dynamicPending = new Promise(() => {})
  const dynamicFixture = evaluateMedusaApp({ dynamicImport: () => dynamicPending })
  void dynamicFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  await waitTurn()
  assert.equal(dynamicFixture.events.at(-1).phase, "link-module-dynamic-import:begin")

  const discoveryPending = new Promise(() => {})
  let importCount = 0
  const discoveryFixture = evaluateMedusaApp({
    dynamicImport: async () => ++importCount === 1
      ? { discoveryPath: "/safe/link-discovery.js" }
      : discoveryPending,
  })
  void discoveryFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  await waitTurn()
  assert.equal(discoveryFixture.events.at(-1).phase, "link-discovery-import:begin")

  const initializePending = new Promise(() => {})
  const hangingFixture = evaluateMedusaApp({ initialize: () => initializePending })
  void hangingFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  await waitTurn()
  assert.equal(hangingFixture.events.at(-1).phase, "link-initialize-call:begin")

  const initializeError = new Error("initialize failed")
  const rejectedFixture = evaluateMedusaApp({ initialize: async () => { throw initializeError } })
  await rejectedFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  assert.ok(rejectedFixture.events.some((event) => event.phase === "link-initialize-call:error"))
  assert.ok(rejectedFixture.events.some((event) => event.phase === "initialize-links:error"))
  assert.equal(rejectedFixture.events.at(-1).phase, "medusa-app:return")

  const successFixture = evaluateMedusaApp()
  await successFixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  assert.ok(successFixture.events.some((event) => event.phase === "initialize-links:end"))
  assert.equal(successFixture.events.at(-1).phase, "medusa-app:return")
}

function migrationResolution() {
  return {
    definition: { key: "inventory" },
    resolutionPath: "/safe/vendor/inventory-module",
    options: {},
    moduleDeclaration: { scope: "internal" },
    moduleExports: {},
  }
}

async function createMigrationFixture(controls = {}) {
  const fixture = evaluateMedusaApp({
    ...controls,
    moduleResolution: migrationResolution(),
  })
  const app = await fixture.exports.MedusaApp({
    modulesConfig: { inventory: { resolve: "/safe/vendor/inventory-module" } },
    servicesConfig: [],
  })
  fixture.events.length = 0
  return { ...fixture, app }
}

async function testMigrationEntrypoints() {
  const success = await createMigrationFixture()
  await success.app.runMigrations()
  const phases = success.events.map((event) => event.phase)
  const orderedBegins = [
    "run-migrations:begin",
    "apply-migration:begin",
    "module-resolutions-build:begin",
    "migration-lock-connection-create:begin",
    "migration-concurrency-resolve:begin",
    "migration-executor:begin",
    "module-run:begin",
    "module-options-prepare:begin",
    "module-transaction:begin",
    "module-advisory-lock:begin",
    "module-migrate-up:begin",
  ]
  let previous = -1
  for (const phase of orderedBegins) {
    const current = phases.indexOf(phase)
    assert.ok(current > previous, `${phase} must occur in order`)
    previous = current
  }
  assert.ok(phases.includes("module-migrate-up:end"))
  assert.ok(phases.includes("module-transaction:end"))
  assert.ok(phases.includes("module-run:end"))

  const transactionPending = new Promise(() => {})
  const transactionStall = await createMigrationFixture({ transaction: () => transactionPending })
  void transactionStall.app.runMigrations()
  await waitTurn()
  assert.equal(transactionStall.events.at(-1).phase, "module-transaction:begin")

  const advisoryPending = new Promise(() => {})
  const advisoryStall = await createMigrationFixture({ advisoryLock: () => advisoryPending })
  void advisoryStall.app.runMigrations()
  await waitTurn()
  assert.equal(advisoryStall.events.at(-1).phase, "module-advisory-lock:begin")

  const migratePending = new Promise(() => {})
  const migrateStall = await createMigrationFixture({ migrateUp: () => migratePending })
  void migrateStall.app.runMigrations()
  await waitTurn()
  assert.equal(migrateStall.events.at(-1).phase, "module-migrate-up:begin")
}

async function testNoRuntime() {
  const fixture = evaluateMedusaApp({}, false)
  const result = await fixture.exports.MedusaApp({ modulesConfig: {}, servicesConfig: [] })
  assert.equal(typeof result.runMigrations, "function")
  assert.equal(fixture.events.length, 0)
}

async function main() {
  await testPatcherGuards()
  await testCustomLinks()
  await testInitializeLinks()
  await testMigrationEntrypoints()
  await testNoRuntime()
  process.stdout.write("medusa-migration patcher and boundary tests: pass\n")
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

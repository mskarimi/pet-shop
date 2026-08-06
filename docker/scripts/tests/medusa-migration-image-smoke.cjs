"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const debugRoot = fs.existsSync("/opt/petshop-debug")
  ? "/opt/petshop-debug"
  : path.resolve(__dirname, "..")
const workspaceRoot = fs.existsSync("/workspace/node_modules/.pnpm")
  ? "/workspace"
  : path.resolve(__dirname, "../../..")
const storeRoot = path.join(workspaceRoot, "node_modules/.pnpm")
const runtime = require(path.join(debugRoot, "medusa-migration-trace-runtime.cjs"))

async function main() {
  const moduleDirectory = fs.readdirSync(storeRoot)
    .find((entry) => entry.startsWith("@medusajs+modules-sdk@2.16.0_"))
  assert.ok(moduleDirectory, "pinned modules-sdk is required")
  const packageRoot = path.join(
    storeRoot,
    moduleDirectory,
    "node_modules/@medusajs/modules-sdk",
  )
  const utilsDirectory = fs.readdirSync(storeRoot)
    .find((entry) => entry.startsWith("@medusajs+utils@2.16.0_"))
  assert.ok(utilsDirectory, "pinned utils package is required")
  const utilsPackageRoot = path.join(
    storeRoot,
    utilsDirectory,
    "node_modules/@medusajs/utils",
  )
  const medusaAppSource = fs.readFileSync(path.join(packageRoot, "dist/medusa-app.js"), "utf8")
  for (const marker of [
    "custom-link-evaluate",
    "initialize-links:begin",
    "link-initialize-call",
    "module-migrate-up",
  ]) {
    assert.ok(medusaAppSource.includes(`\"${marker}`), `missing patched marker ${marker}`)
  }
  assert.doesNotMatch(
    medusaAppSource,
    /require\s*\([^)]*(?:medusa-migration-trace|petshop-debug)/,
  )

  const { MedusaModule } = require(packageRoot)
  const { MedusaApp } = require(path.join(packageRoot, "dist/medusa-app.js"))
  const { Modules } = require(utilsPackageRoot)
  assert.equal(typeof MedusaModule.bootstrapAll, "function")

  function imageSmokeSyncLink() { return [] }
  async function imageSmokeAsyncLink() { return [] }
  const linkModule = {
    async initialize(_config, linkModules) {
      const evaluatedLinks = await Promise.all(linkModules)
      assert.deepEqual(evaluatedLinks, [[], []])
      return { initialized: true }
    },
    getMigrationPlanner() { return undefined },
  }
  const app = await MedusaApp({
    modulesConfig: { [Modules.LINK]: linkModule },
    linkModules: [imageSmokeSyncLink, imageSmokeAsyncLink],
    servicesConfig: [],
    sharedResourcesConfig: { database: { clientUrl: "" } },
  })
  assert.equal(typeof app.runMigrations, "function")
  await app.onApplicationPrepareShutdown()
  await app.onApplicationShutdown()

  runtime.emit({ phase: "diagnostic-image-smoke:end" })
}

main().catch((error) => {
  runtime.emit({ phase: "diagnostic-image-smoke:error", ...runtime.sanitizeError(error) })
  console.error(error.name)
  process.exitCode = 1
})

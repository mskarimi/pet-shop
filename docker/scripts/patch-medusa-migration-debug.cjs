"use strict"

const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")

const RUNTIME_SYMBOL_SOURCE = 'Symbol.for("pawsland.medusa.migration.trace.runtime")'
const ORIGINAL_CHECKSUMS = Object.freeze({
  "medusa-module.js": "b7f1a3ac78dc620a84c70c3426dbeca337bdf57b244a088d5068050fb92add7b",
  "medusa-app.js": "af80e6f68928108cb4aba57fe10efd21eb7cc501be24b25f94080c71e6db55d3",
  "medusa-app-loader.js": "c846cddaca565580c7c6526ce9354df729039b89bf2516e3e879218e3b1afd0a",
})

const REQUIRED_PHASES = Object.freeze({
  "medusa-module.js": [
    "module-bootstrap",
    "module-resolution",
    "module-loader",
  ],
  "medusa-app.js": [
    "medusa-app",
    "load-modules",
    "event-bus-resolution",
    "custom-links-collect",
    "joiner-configs-collect",
    "custom-link-evaluate",
    "initialize-links",
    "link-module-dynamic-import",
    "link-discovery-import",
    "link-resources-resolution",
    "link-initialize-call",
    "migration-planner-resolution",
    "loaded-schema",
    "schema-clean-merge",
    "entity-map",
    "remote-query-construction",
    "application-prepare-shutdown",
    "application-shutdown",
    "medusa-app:return",
    "medusa-app-migrate-up",
    "run-migrations",
    "apply-migration",
    "module-resolutions-build",
    "migration-lock-connection-create",
    "migration-concurrency-resolve",
    "migration-executor",
    "module-run",
    "module-options-prepare",
    "module-transaction",
    "module-advisory-lock",
    "module-migrate-up",
  ],
  "medusa-app-loader.js": ["run-modules-migrations"],
})

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex")

function replaceExactly(source, needle, replacement, label) {
  const count = source.split(needle).length - 1
  if (count !== 1) {
    throw new Error(`${label}: expected one insertion anchor, found ${count}`)
  }
  return source.replace(needle, replacement)
}

function patchMedusaModule(source) {
  let patched = replaceExactly(
    source,
    'const types_1 = require("./types");\n',
    'const types_1 = require("./types");\nconst traceRuntime = globalThis[Symbol.for("pawsland.medusa.migration.trace.runtime")];\nconst traceAsync = (phase, context, operation, resultMetadata) => traceRuntime?.traceAsync ? traceRuntime.traceAsync(phase, context, operation, resultMetadata) : operation();\nconst traceSync = (phase, context, operation, resultMetadata) => traceRuntime?.traceSync ? traceRuntime.traceSync(phase, context, operation, resultMetadata) : operation();\n',
    "medusa-module trace helpers",
  )

  const replacements = [
    [
      '        await (0, utils_1.promiseAll)(modulesOptions.map(async (moduleOptions) => {\n            const { moduleKey, defaultPath, declaration, moduleExports, sharedContainer, moduleDefinition, injectedDependencies, } = moduleOptions;\n',
      '        await (0, utils_1.promiseAll)(modulesOptions.map(async (moduleOptions) => {\n            const { moduleKey, defaultPath, declaration, moduleExports, sharedContainer, moduleDefinition, injectedDependencies, } = moduleOptions;\n            return await traceAsync("module-bootstrap", { moduleKey }, async () => {\n',
      "module bootstrap begin",
    ],
    [
      '            const moduleResolutions = (0, loaders_1.registerMedusaModule)({\n                moduleKey,\n                moduleDeclaration: modDeclaration,\n                moduleExports,\n                definition: moduleDefinition,\n                cwd,\n            });\n',
      '            const moduleResolutions = traceSync("module-resolution", { moduleKey }, () => (0, loaders_1.registerMedusaModule)({\n                moduleKey,\n                moduleDeclaration: modDeclaration,\n                moduleExports,\n                definition: moduleDefinition,\n                cwd,\n            }));\n',
      "module resolution",
    ],
    [
      '                await (0, loaders_1.moduleLoader)({\n                    container,\n                    moduleResolutions,\n                    logger: logger_,\n                    migrationOnly,\n                    schemaOnly,\n                    loaderOnly,\n                });\n',
      '                await traceAsync("module-loader", { moduleKey }, () => (0, loaders_1.moduleLoader)({\n                    container,\n                    moduleResolutions,\n                    logger: logger_,\n                    migrationOnly,\n                    schemaOnly,\n                    loaderOnly,\n                }));\n',
      "module loader",
    ],
    [
      '            loadedModules.push({\n                hashKey,\n                modDeclaration,\n                moduleResolutions,\n                container,\n                finishLoading,\n            });\n        }));\n',
      '            loadedModules.push({\n                hashKey,\n                modDeclaration,\n                moduleResolutions,\n                container,\n                finishLoading,\n            });\n            });\n        }));\n',
      "module bootstrap end",
    ],
  ]

  for (const [needle, replacement, label] of replacements) {
    patched = replaceExactly(patched, needle, replacement, label)
  }
  return patched
}

function patchMedusaApp(source) {
  let patched = replaceExactly(
    source,
    'const LinkModulePackage = utils_1.MODULE_PACKAGE_NAMES[utils_1.Modules.LINK];\n',
    'const LinkModulePackage = utils_1.MODULE_PACKAGE_NAMES[utils_1.Modules.LINK];\nconst traceRuntime = globalThis[Symbol.for("pawsland.medusa.migration.trace.runtime")];\nconst traceAsync = (phase, context, operation, resultMetadata) => traceRuntime?.traceAsync ? traceRuntime.traceAsync(phase, context, operation, resultMetadata) : operation();\nconst traceSync = (phase, context, operation, resultMetadata) => traceRuntime?.traceSync ? traceRuntime.traceSync(phase, context, operation, resultMetadata) : operation();\nconst safeResolverBasename = (value) => typeof value === "string" ? value.split(/[\\\\/]/).pop()?.slice(0, 120) : undefined;\n',
    "medusa-app trace helpers",
  )

  const replacements = [
    [
      'async function initializeLinks({ config, linkModules, injectedDependencies, moduleExports, migrationOnly = false, schemaOnly = false, }) {\n    try {\n',
      'async function initializeLinks({ config, linkModules, injectedDependencies, moduleExports, migrationOnly = false, schemaOnly = false, }) {\n    const initializeLinksHeartbeat = traceRuntime?.startHeartbeat?.({ phase: "initialize-links" });\n    traceRuntime?.emit?.({ phase: "initialize-links:begin" });\n    try {\n',
      "initializeLinks begin",
    ],
    [
      '            const module = await (0, utils_1.dynamicImport)(LinkModulePackage);\n',
      '            const module = await traceAsync("link-module-dynamic-import", {}, () => (0, utils_1.dynamicImport)(LinkModulePackage));\n',
      "link package import",
    ],
    [
      '                const reExportedLoadedModule = await (0, utils_1.dynamicImport)(module.discoveryPath);\n',
      '                const reExportedLoadedModule = await traceAsync("link-discovery-import", {}, () => (0, utils_1.dynamicImport)(module.discoveryPath));\n',
      "link discovery import",
    ],
    [
      '        const { initialize, getMigrationPlanner } = resources;\n        const linkResolution = await initialize(config, linkModules, injectedDependencies, undefined, migrationOnly, schemaOnly);\n        return {\n',
      '        const { initialize, getMigrationPlanner } = traceSync("link-resources-resolution", {}, () => resources);\n        const linkResolution = await traceAsync("link-initialize-call", {}, () => initialize(config, linkModules, injectedDependencies, undefined, migrationOnly, schemaOnly));\n        traceSync("migration-planner-resolution", {}, () => getMigrationPlanner);\n        traceRuntime?.emit?.({ phase: "initialize-links:end" });\n        return {\n',
      "link initialize call",
    ],
    [
      '    catch (err) {\n        console.warn("Error initializing link modules.", err);\n        return {\n',
      '    catch (err) {\n        traceRuntime?.emit?.({ phase: "initialize-links:error", ...traceRuntime?.sanitizeError?.(err) });\n        console.warn("Error initializing link modules.", err);\n        return {\n',
      "initializeLinks error",
    ],
    [
      '            getMigrationPlanner: () => void 0,\n        };\n    }\n}\nfunction isMedusaModule',
      '            getMigrationPlanner: () => void 0,\n        };\n    }\n    finally {\n        traceRuntime?.stopHeartbeat?.(initializeLinksHeartbeat);\n    }\n}\nfunction isMedusaModule',
      "initializeLinks finally",
    ],
    [
      'async function MedusaApp_({ sharedContainer, sharedResourcesConfig, servicesConfig, medusaConfigPath, modulesConfigFileName, modulesConfig, linkModules, remoteFetchData, injectedDependencies = {}, migrationOnly = false, schemaOnly = false, loaderOnly = false, workerMode = "shared", cwd = process.cwd(), } = {}) {\n',
      'async function MedusaApp_({ sharedContainer, sharedResourcesConfig, servicesConfig, medusaConfigPath, modulesConfigFileName, modulesConfig, linkModules, remoteFetchData, injectedDependencies = {}, migrationOnly = false, schemaOnly = false, loaderOnly = false, workerMode = "shared", cwd = process.cwd(), } = {}) {\n    const medusaAppHeartbeat = traceRuntime?.startHeartbeat?.({ phase: "medusa-app" });\n    traceRuntime?.emit?.({ phase: "medusa-app:begin" });\n    try {\n',
      "MedusaApp begin",
    ],
    [
      '    const onApplicationShutdown = async () => {\n        await (0, utils_1.promiseAll)([\n            medusa_module_1.MedusaModule.onApplicationShutdown(),\n            sharedContainer_.dispose(),\n        ]);\n    };\n    const onApplicationPrepareShutdown = async () => {\n        await (0, utils_1.promiseAll)([medusa_module_1.MedusaModule.onApplicationPrepareShutdown()]);\n    };\n',
      '    const onApplicationShutdown = async () => traceAsync("application-shutdown", {}, () => (0, utils_1.promiseAll)([\n            medusa_module_1.MedusaModule.onApplicationShutdown(),\n            sharedContainer_.dispose(),\n        ]));\n    const onApplicationPrepareShutdown = async () => traceAsync("application-prepare-shutdown", {}, () => (0, utils_1.promiseAll)([medusa_module_1.MedusaModule.onApplicationPrepareShutdown()]));\n',
      "application shutdown closures",
    ],
    [
      '    const allModules = await loadModules({\n        modulesConfig: modules,\n        sharedContainer: sharedContainer_,\n        sharedResourcesConfig: { database: dbData },\n        migrationOnly,\n        schemaOnly,\n        loaderOnly,\n        workerMode,\n        cwd,\n    });\n',
      '    const allModules = await traceAsync("load-modules", {}, () => loadModules({\n        modulesConfig: modules,\n        sharedContainer: sharedContainer_,\n        sharedResourcesConfig: { database: dbData },\n        migrationOnly,\n        schemaOnly,\n        loaderOnly,\n        workerMode,\n        cwd,\n    }), (result) => ({ resultCount: Object.keys(result).length }));\n',
      "loadModules boundary",
    ],
    [
      '        query.graph = query;\n        query.gql = query;\n        return {\n',
      '        query.graph = query;\n        query.gql = query;\n        const medusaAppResult = {\n',
      "loader-only MedusaApp return",
    ],
    [
      '            linkMigrationExecutionPlanner: () => {\n                throw new Error("Migrations planner is not avaibable in loaderOnly mode");\n            },\n        };\n    }\n    // Share Event bus with link modules\n',
      '            linkMigrationExecutionPlanner: () => {\n                throw new Error("Migrations planner is not avaibable in loaderOnly mode");\n            },\n        };\n        traceRuntime?.emit?.({ phase: "medusa-app:end" });\n        traceRuntime?.emit?.({ phase: "medusa-app:return" });\n        return medusaAppResult;\n    }\n    // Share Event bus with link modules\n',
      "loader-only MedusaApp evaluated return",
    ],
    [
      '    injectedDependencies[utils_1.Modules.EVENT_BUS] = sharedContainer_.resolve(utils_1.Modules.EVENT_BUS, {\n        allowUnregistered: true,\n    });\n',
      '    injectedDependencies[utils_1.Modules.EVENT_BUS] = traceSync("event-bus-resolution", {}, () => sharedContainer_.resolve(utils_1.Modules.EVENT_BUS, {\n        allowUnregistered: true,\n    }));\n',
      "event bus resolution",
    ],
    [
      '    linkModules.push(...medusa_module_1.MedusaModule.getCustomLinks());\n    const allLoadedJoinerConfigs = medusa_module_1.MedusaModule.getAllJoinerConfigs();\n',
      '    const collectedCustomLinks = traceSync("custom-links-collect", {}, () => medusa_module_1.MedusaModule.getCustomLinks(), (result) => ({ resultCount: result.length }));\n    linkModules.push(...collectedCustomLinks);\n    const allLoadedJoinerConfigs = traceSync("joiner-configs-collect", {}, () => medusa_module_1.MedusaModule.getAllJoinerConfigs(), (result) => ({ resultCount: result.length }));\n',
      "custom links and joiner configs",
    ],
    [
      '            linkModules[linkIdx] = customLink(allLoadedJoinerConfigs);\n',
      '            const linkContext = { linkIndex: linkIdx, functionName: customLink.name || "anonymous" };\n            linkModules[linkIdx] = traceRuntime?.observeMaybePromise ? traceRuntime.observeMaybePromise("custom-link-evaluate", linkContext, () => customLink(allLoadedJoinerConfigs)) : customLink(allLoadedJoinerConfigs);\n',
      "custom link evaluation",
    ],
    [
      '    const loadedSchema = getLoadedSchema();\n    const { schema, notFound } = cleanAndMergeSchema(loadedSchema);\n    const entitiesMap = schema.getTypeMap();\n    const remoteQuery = new remote_query_1.RemoteQuery({\n        servicesConfig,\n        customRemoteFetchData: remoteFetchData,\n        entitiesMap,\n    });\n',
      '    const loadedSchema = traceSync("loaded-schema", {}, () => getLoadedSchema(), (result) => ({ schemaLength: result.length }));\n    const { schema, notFound } = traceSync("schema-clean-merge", { schemaLength: loadedSchema.length }, () => cleanAndMergeSchema(loadedSchema));\n    const entitiesMap = traceSync("entity-map", {}, () => schema.getTypeMap(), (result) => ({ typeCount: Object.keys(result).length }));\n    const remoteQuery = traceSync("remote-query-construction", { typeCount: Object.keys(entitiesMap).length, serviceConfigCount: servicesConfig?.length ?? 0 }, () => new remote_query_1.RemoteQuery({\n        servicesConfig,\n        customRemoteFetchData: remoteFetchData,\n        entitiesMap,\n    }));\n',
      "schema and RemoteQuery",
    ],
    [
      '    const applyMigration = async ({ modulesNames, action = "run", allOrNothing = false, }) => {\n        const moduleResolutions = Array.from(new Set(modulesNames)).map((moduleName) => {\n',
      '    const applyMigration = async ({ modulesNames, action = "run", allOrNothing = false, }) => traceAsync("apply-migration", {}, async () => {\n        const moduleResolutions = traceSync("module-resolutions-build", {}, () => Array.from(new Set(modulesNames)).map((moduleName) => {\n',
      "apply migration begin",
    ],
    [
      '            };\n        });\n        const missingModules = moduleResolutions\n',
      '            };\n        }));\n        const missingModules = moduleResolutions\n',
      "module resolutions build end",
    ],
    [
      '        const lockKnex = utils_1.ModulesSdkUtils.createPgConnection({\n            ...dbData,\n            pool: { min: 1, max: 1 },\n        });\n        const run = async ({ resolution: moduleResolution }, migrationNames) => {\n            if (!moduleResolution.options?.database &&\n                moduleResolution.moduleDeclaration?.scope === types_1.MODULE_SCOPE.INTERNAL) {\n                moduleResolution.options ??= {};\n                moduleResolution.options.database = {\n                    ...(sharedResourcesConfig?.database ?? {}),\n                };\n                moduleResolution.options.database.debug ??=\n                    sharedResourcesConfig?.database?.debug;\n            }\n            const migrationOptions = {\n                moduleKey: moduleResolution.definition.key,\n                modulePath: moduleResolution.resolutionPath,\n                container: sharedContainer,\n                options: moduleResolution.options,\n                moduleExports: moduleResolution.moduleExports,\n                cwd,\n            };\n',
      '        const lockKnex = traceSync("migration-lock-connection-create", {}, () => utils_1.ModulesSdkUtils.createPgConnection({\n            ...dbData,\n            pool: { min: 1, max: 1 },\n        }));\n        const run = async ({ resolution: moduleResolution }, migrationNames) => {\n            const moduleContext = { moduleKey: moduleResolution.definition.key, resolver: safeResolverBasename(moduleResolution.resolutionPath) };\n            return await traceAsync("module-run", moduleContext, async () => {\n            const migrationOptions = traceSync("module-options-prepare", moduleContext, () => {\n                if (!moduleResolution.options?.database &&\n                    moduleResolution.moduleDeclaration?.scope === types_1.MODULE_SCOPE.INTERNAL) {\n                    moduleResolution.options ??= {};\n                    moduleResolution.options.database = {\n                        ...(sharedResourcesConfig?.database ?? {}),\n                    };\n                    moduleResolution.options.database.debug ??=\n                        sharedResourcesConfig?.database?.debug;\n                }\n                return {\n                    moduleKey: moduleResolution.definition.key,\n                    modulePath: moduleResolution.resolutionPath,\n                    container: sharedContainer,\n                    options: moduleResolution.options,\n                    moduleExports: moduleResolution.moduleExports,\n                    cwd,\n                };\n            });\n',
      "lock connection and module preparation",
    ],
    [
      '            await lockKnex.transaction(async (trx) => {\n                await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [lockKey]);\n',
      '            await traceAsync("module-transaction", moduleContext, () => lockKnex.transaction(async (trx) => {\n                await traceAsync("module-advisory-lock", moduleContext, () => trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [lockKey]));\n',
      "transaction and advisory lock",
    ],
    [
      '                    const ranMigrationsResult = await medusa_module_1.MedusaModule.migrateUp(migrationOptions);\n',
      '                    const ranMigrationsResult = await traceAsync("module-migrate-up", moduleContext, () => medusa_module_1.MedusaModule.migrateUp(migrationOptions));\n',
      "MedusaModule migrateUp invocation",
    ],
    [
      '            });\n        };\n        const concurrency = parseInt(process.env.DB_MIGRATION_CONCURRENCY ?? "1");\n',
      '            }));\n            });\n        };\n        const concurrency = traceSync("migration-concurrency-resolve", {}, () => parseInt(process.env.DB_MIGRATION_CONCURRENCY ?? "1"), (result) => ({ concurrency: result }));\n',
      "module run and concurrency",
    ],
    [
      '            const results = await (0, utils_1.executeWithConcurrency)(moduleResolutions.map((a) => () => run(a)), concurrency);\n',
      '            const results = await traceAsync("migration-executor", { concurrency }, () => (0, utils_1.executeWithConcurrency)(moduleResolutions.map((a) => () => run(a)), concurrency));\n',
      "migration executor",
    ],
    [
      '            await lockKnex.destroy();\n        }\n    };\n    const runMigrations = async ({ allOrNothing = false } = {\n',
      '            await lockKnex.destroy();\n        }\n    });\n    const runMigrations = async ({ allOrNothing = false } = {\n',
      "apply migration end",
    ],
    [
      '    }) => {\n        await applyMigration({\n            modulesNames: Object.keys(allModules),\n            allOrNothing,\n        });\n    };\n',
      '    }) => traceAsync("run-migrations", {}, () => applyMigration({\n            modulesNames: Object.keys(allModules),\n            allOrNothing,\n        }));\n',
      "run migrations",
    ],
    [
      '    const indexModule = sharedContainer_.resolve(utils_1.Modules.INDEX, {\n        allowUnregistered: true,\n    });\n    return {\n',
      '    const indexModule = sharedContainer_.resolve(utils_1.Modules.INDEX, {\n        allowUnregistered: true,\n    });\n    const medusaAppResult = {\n',
      "normal MedusaApp return",
    ],
    [
      '        sharedContainer: sharedContainer_,\n    };\n}\nasync function MedusaApp(options = {}) {\n',
      '        sharedContainer: sharedContainer_,\n    };\n    traceRuntime?.emit?.({ phase: "medusa-app:end" });\n    traceRuntime?.emit?.({ phase: "medusa-app:return" });\n    return medusaAppResult;\n    }\n    catch (error) {\n        traceRuntime?.emit?.({ phase: "medusa-app:error", ...traceRuntime?.sanitizeError?.(error) });\n        throw error;\n    }\n    finally {\n        traceRuntime?.stopHeartbeat?.(medusaAppHeartbeat);\n    }\n}\nasync function MedusaApp(options = {}) {\n',
      "MedusaApp catch and finally",
    ],
    [
      'async function MedusaAppMigrateUp(options = {}) {\n    const migrationOnly = true;\n',
      'async function MedusaAppMigrateUp(options = {}) {\n    return await traceAsync("medusa-app-migrate-up", {}, async () => {\n    const migrationOnly = true;\n',
      "MedusaAppMigrateUp begin",
    ],
    [
      '    await runMigrations({ allOrNothing: options.allOrNothing }).finally(medusa_module_1.MedusaModule.clearInstances);\n}\nasync function MedusaAppMigrateDown',
      '    await runMigrations({ allOrNothing: options.allOrNothing }).finally(medusa_module_1.MedusaModule.clearInstances);\n    });\n}\nasync function MedusaAppMigrateDown',
      "MedusaAppMigrateUp end",
    ],
  ]

  for (const [needle, replacement, label] of replacements) {
    patched = replaceExactly(patched, needle, replacement, label)
  }
  return patched
}

function patchFrameworkLoader(source) {
  let patched = replaceExactly(
    source,
    'const container_1 = require("./container");\n',
    'const container_1 = require("./container");\nconst traceRuntime = globalThis[Symbol.for("pawsland.medusa.migration.trace.runtime")];\nconst traceAsync = (phase, context, operation) => traceRuntime?.traceAsync ? traceRuntime.traceAsync(phase, context, operation) : operation();\n',
    "framework trace helpers",
  )
  patched = replaceExactly(
    patched,
    '    async runModulesMigrations(options = {\n        action: "run",\n    }) {\n        const configModules = this.mergeDefaultModules(config_1.configManager.config.modules);\n',
    '    async runModulesMigrations(options = {\n        action: "run",\n    }) {\n        return await traceAsync("run-modules-migrations", {}, async () => {\n        const configModules = this.mergeDefaultModules(config_1.configManager.config.modules);\n',
    "runModulesMigrations begin",
  )
  patched = replaceExactly(
    patched,
    '        else if (options.action === "generate") {\n            await (0, modules_sdk_1.MedusaAppMigrateGenerate)(options.moduleNames, migrationOptions);\n        }\n    }\n    /**\n     * Return an instance of the link module migration planner.\n',
    '        else if (options.action === "generate") {\n            await (0, modules_sdk_1.MedusaAppMigrateGenerate)(options.moduleNames, migrationOptions);\n        }\n        });\n    }\n    /**\n     * Return an instance of the link module migration planner.\n',
    "runModulesMigrations end",
  )
  return patched
}

function resolveTargets(medusaModulePath) {
  const marker = "/node_modules/.pnpm/"
  const markerIndex = medusaModulePath.indexOf(marker)
  if (markerIndex < 0) throw new Error("Medusa module path is outside node_modules/.pnpm")
  const storeRoot = medusaModulePath.slice(0, markerIndex + marker.length - 1)
  const medusaAppPath = path.join(path.dirname(medusaModulePath), "medusa-app.js")
  const frameworkLoaderCandidates = fs.readdirSync(storeRoot)
    .filter((name) => name.startsWith("@medusajs+framework@2.16.0_"))
    .map((name) => path.join(
      storeRoot,
      name,
      "node_modules/@medusajs/framework/dist/medusa-app-loader.js",
    ))
    .filter((candidate) => fs.existsSync(candidate))
  if (frameworkLoaderCandidates.length !== 1) {
    throw new Error(`expected one pinned framework loader, found ${frameworkLoaderCandidates.length}`)
  }
  return [
    { target: medusaModulePath, transform: patchMedusaModule },
    { target: medusaAppPath, transform: patchMedusaApp },
    { target: frameworkLoaderCandidates[0], transform: patchFrameworkLoader },
  ]
}

function preparePatch({ target, transform }) {
  const basename = path.basename(target)
  const original = fs.readFileSync(target, "utf8")
  const originalChecksum = sha256(original)
  const expectedChecksum = ORIGINAL_CHECKSUMS[basename]
  if (originalChecksum !== expectedChecksum) {
    const modificationHint = original.includes(RUNTIME_SYMBOL_SOURCE)
      ? " (already modified or unknown instrumented vendor file)"
      : ""
    throw new Error(
      `${basename}: unexpected original checksum ${originalChecksum}${modificationHint}`,
    )
  }
  if (/require\s*\([^)]*(?:medusa-migration-trace|petshop-debug)/.test(original)) {
    throw new Error(`${basename}: tracer/preload require detected before patching`)
  }

  const patched = transform(original)
  if (/require\s*\([^)]*(?:medusa-migration-trace|petshop-debug)/.test(patched)) {
    throw new Error(`${basename}: tracer/preload require introduced into vendor code`)
  }
  if (!patched.includes(RUNTIME_SYMBOL_SOURCE)) {
    throw new Error(`${basename}: global trace runtime lookup missing`)
  }
  for (const phase of REQUIRED_PHASES[basename]) {
    if (!patched.includes(`"${phase}`)) {
      throw new Error(`${basename}: missing trace phase ${phase}`)
    }
  }

  return {
    target,
    patched,
    mode: fs.statSync(target).mode,
    report: {
      file: basename,
      originalChecksum,
      patchedChecksum: sha256(patched),
      requiredPhaseCount: REQUIRED_PHASES[basename].length,
    },
  }
}

function atomicWrite(prepared) {
  const temporary = path.join(
    path.dirname(prepared.target),
    `.${path.basename(prepared.target)}.trace-${process.pid}.tmp`,
  )
  let descriptor
  try {
    descriptor = fs.openSync(temporary, "wx", prepared.mode)
    fs.writeFileSync(descriptor, prepared.patched, "utf8")
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    descriptor = undefined
    fs.renameSync(temporary, prepared.target)
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor)
    try { fs.unlinkSync(temporary) } catch {}
    throw error
  }
}

function run(medusaModulePath) {
  if (!medusaModulePath) throw new Error("missing Medusa modules-sdk compiled-file path")
  const prepared = resolveTargets(path.resolve(medusaModulePath)).map(preparePatch)
  for (const item of prepared) atomicWrite(item)
  for (const item of prepared) process.stdout.write(`${JSON.stringify(item.report)}\n`)
  return prepared.map((item) => item.report)
}

if (require.main === module) {
  run(process.argv[2])
}

module.exports = {
  ORIGINAL_CHECKSUMS,
  REQUIRED_PHASES,
  patchFrameworkLoader,
  patchMedusaApp,
  patchMedusaModule,
  run,
  sha256,
}

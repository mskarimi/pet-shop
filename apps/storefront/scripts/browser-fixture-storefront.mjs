import { spawn } from "node:child_process"
import { once } from "node:events"
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const source = fileURLToPath(new URL("../", import.meta.url))
const projectFiles = [
  "check-env-variables.js",
  "env.d.ts",
  "next.config.js",
  "package.json",
  "postcss.config.js",
  "public",
  "routing-config.js",
  "src",
  "tailwind.config.ts",
  "tsconfig.json",
]

export function startFixtureStorefront(port, env, options = {}) {
  const mode = options.mode ?? process.env.STOREFRONT_MODE ?? "dev"
  const isProd = mode === "prod"
  // Next's data cache and the navbar snapshot must belong to this fixture.
  const cwd = mkdtempSync(join(tmpdir(), "petshop-browser-"))
  try {
    const filesToCopy = isProd ? [...projectFiles, ".next"] : projectFiles
    for (const name of filesToCopy) {
      cpSync(join(source, name), join(cwd, name), { recursive: true })
    }
    symlinkSync(join(source, "node_modules"), join(cwd, "node_modules"), "dir")
    const nextArgs = isProd
      ? ["exec", "next", "start", "-p", String(port), "-H", "127.0.0.1"]
      : ["exec", "next", "dev", "-p", String(port), "-H", "127.0.0.1"]
    const processHandle = spawn("pnpm", nextArgs, {
      cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...env,
        MINIO_PUBLIC_INTERNAL_URL: env.MEDUSA_INTERNAL_URL,
        MINIO_MEDUSA_BUCKET: "fixture-commerce",
        MINIO_STRAPI_BUCKET: "fixture-content",
      },
    })
    return {
      processHandle,
      async stop() {
        try {
          if (processHandle.exitCode === null && processHandle.signalCode === null) {
            const closed = once(processHandle, "close")
            process.kill(-processHandle.pid, "SIGTERM")
            await closed
          }
        } finally {
          rmSync(cwd, { recursive: true, force: true })
        }
      },
    }
  } catch (error) {
    rmSync(cwd, { recursive: true, force: true })
    throw error
  }
}

import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const scriptDir = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDir, "..")
const generatedClientIndexPath = resolve(projectRoot, "node_modules", ".prisma", "client", "index.js")
const prismaBinPath = resolve(
  projectRoot,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "prisma.cmd" : "prisma"
)

function needsRegenerate(): boolean {
  if (!existsSync(generatedClientIndexPath)) {
    return true
  }

  const generatedClient = readFileSync(generatedClientIndexPath, "utf8")
  return /"copyEngine":\s*false/.test(generatedClient)
}

function buildGenerateEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  delete env.PRISMA_GENERATE_NO_ENGINE
  delete env.npm_config_prisma_generate_no_engine
  delete env.npm_config_no_engine
  delete env.npm_config_noEngine
  return env
}

if (!needsRegenerate()) {
  console.log("[prisma:ensure] Generated client is ready")
  process.exit(0)
}

if (!existsSync(prismaBinPath)) {
  console.error(`[prisma:ensure] Prisma CLI not found at ${prismaBinPath}`)
  process.exit(1)
}

console.warn("[prisma:ensure] Prisma client is stale (copyEngine=false). Regenerating...")

execFileSync(prismaBinPath, ["generate", "--schema=prisma/schema"], {
  cwd: projectRoot,
  stdio: "inherit",
  env: buildGenerateEnv(),
})

if (needsRegenerate()) {
  console.error("[prisma:ensure] Prisma client is still stale after regenerate")
  process.exit(1)
}

console.log("[prisma:ensure] Prisma client regenerated successfully")

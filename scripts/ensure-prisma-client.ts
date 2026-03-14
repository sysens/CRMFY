import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const scriptDir = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDir, "..")
const generatedClientIndexPath = resolve(projectRoot, "node_modules", ".prisma", "client", "index.js")
const generatedClientSchemaPath = resolve(projectRoot, "node_modules", ".prisma", "client", "schema.prisma")
const generatedSchemaHashPath = resolve(projectRoot, "node_modules", ".prisma", "client", "schema.hash")
const prismaSchemaDir = resolve(projectRoot, "prisma", "schema")
const prismaConfigPath = resolve(projectRoot, "prisma.config.ts")
const prismaBinCandidates =
  process.platform === "win32"
    ? [
        resolve(projectRoot, "node_modules", ".bin", "prisma.cmd"),
        resolve(projectRoot, "node_modules", ".bin", "prisma.exe"),
      ]
    : [resolve(projectRoot, "node_modules", ".bin", "prisma")]

function resolvePrismaBinPath(): string {
  return prismaBinCandidates.find((candidatePath) => existsSync(candidatePath)) ?? prismaBinCandidates[0]
}

function getSchemaSourceFiles(currentDir: string): string[] {
  return readdirSync(currentDir, { withFileTypes: true })
    .flatMap((entry) => {
      const absolutePath = resolve(currentDir, entry.name)
      if (entry.isDirectory()) {
        return getSchemaSourceFiles(absolutePath)
      }

      if (entry.isFile() && entry.name.endsWith(".prisma")) {
        return [absolutePath]
      }

      return []
    })
    .sort()
}

function computeSchemaHash(): string {
  const hash = createHash("sha256")
  const sourceFiles = [...getSchemaSourceFiles(prismaSchemaDir), prismaConfigPath]

  for (const absolutePath of sourceFiles) {
    if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
      continue
    }

    hash.update(absolutePath.replace(projectRoot, ""))
    hash.update("\n")
    hash.update(readFileSync(absolutePath))
    hash.update("\n")
  }

  return hash.digest("hex")
}

function needsRegenerate(): boolean {
  if (!existsSync(generatedClientIndexPath) || !existsSync(generatedClientSchemaPath)) {
    return true
  }

  const generatedClient = readFileSync(generatedClientIndexPath, "utf8")
  if (/"copyEngine":\s*false/.test(generatedClient)) {
    return true
  }

  const currentSchemaHash = computeSchemaHash()
  const generatedSchemaHash = existsSync(generatedSchemaHashPath)
    ? readFileSync(generatedSchemaHashPath, "utf8").trim()
    : ""

  return currentSchemaHash !== generatedSchemaHash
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

const prismaBinPath = resolvePrismaBinPath()

if (!existsSync(prismaBinPath)) {
  console.error(`[prisma:ensure] Prisma CLI not found at ${prismaBinPath}`)
  process.exit(1)
}

console.warn("[prisma:ensure] Prisma client is stale (copyEngine=false). Regenerating...")

execFileSync(prismaBinPath, ["generate"], {
  cwd: projectRoot,
  stdio: "inherit",
  env: buildGenerateEnv(),
})

writeFileSync(generatedSchemaHashPath, `${computeSchemaHash()}\n`, "utf8")

if (needsRegenerate()) {
  console.error("[prisma:ensure] Prisma client is still stale after regenerate")
  process.exit(1)
}

console.log("[prisma:ensure] Prisma client regenerated successfully")

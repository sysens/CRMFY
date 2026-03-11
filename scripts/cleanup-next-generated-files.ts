import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

const projectRoot = process.cwd()
const nextEnvPath = path.resolve(projectRoot, "next-env.d.ts")
const tsconfigPath = path.resolve(projectRoot, "tsconfig.json")
const generatedDistDirPrefixes = [".next-e2e-local-", ".next-e2e-"]

function sanitizeNextEnv(contents: string): string {
  return contents
    .split(/\r?\n/)
    .filter((line) => !line.includes('.next-e2e-local-') && !line.includes('.next-e2e-'))
    .join("\n")
    .trimEnd()
    .concat("\n")
}

function sanitizeTsconfig(contents: string): string {
  return contents.replace(
    /\s*"\.next-e2e(?:-local)?-[^"]+\/(?:dev\/)?types\/\*\*\/\*\.ts",?\r?\n/g,
    ""
  )
}

function rewriteIfNeeded(filePath: string, nextContents: string): void {
  const currentContents = readFileSync(filePath, "utf8")
  if (currentContents !== nextContents) {
    writeFileSync(filePath, nextContents, "utf8")
  }
}

export function cleanupGeneratedNextFiles(): void {
  if (existsSync(nextEnvPath)) {
    rewriteIfNeeded(nextEnvPath, sanitizeNextEnv(readFileSync(nextEnvPath, "utf8")))
  }

  if (existsSync(tsconfigPath)) {
    rewriteIfNeeded(tsconfigPath, sanitizeTsconfig(readFileSync(tsconfigPath, "utf8")))
  }

  for (const entry of readdirSync(projectRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue
    }

    if (!generatedDistDirPrefixes.some((prefix) => entry.name.startsWith(prefix))) {
      continue
    }

    rmSync(path.resolve(projectRoot, entry.name), { recursive: true, force: true })
  }
}

if (import.meta.main) {
  cleanupGeneratedNextFiles()
}

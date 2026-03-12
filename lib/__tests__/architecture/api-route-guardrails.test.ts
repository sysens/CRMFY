import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROUTES_ROOT = path.join(process.cwd(), "app", "api")

const DB_CLIENT_IMPORT_PATTERNS = [
  /from\s+["']@\/lib\/server\/db\/client["']/,
  /from\s+["']@\/lib\/server\/core\/db["']/,
]

const UNAUTHENTICATED_DB_ROUTE_ALLOWLIST = [
  /^app\/api\/auth\//,
  /^app\/api\/public\//,
  /^app\/api\/cron\//,
  /^app\/api\/health\/route\.ts$/,
  /^app\/api\/metrics\//,
  /^app\/api\/admin\/metrics\/route\.ts$/,
  /^app\/api\/docs\/route\.ts$/,
  /^app\/api\/media\/telegram\/route\.ts$/,
  /^app\/api\/monitoring\//,
  /^app\/api\/integrations\/[^/]+\/callback\/route\.ts$/,
]

function listRouteFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...listRouteFiles(fullPath))
      continue
    }

    if (entry.isFile() && entry.name === "route.ts") {
      files.push(fullPath)
    }
  }

  return files
}

function toRepoPath(filePath: string): string {
  return path.relative(process.cwd(), filePath).replace(/\\/g, "/")
}

function routeUsesScopedAuth(source: string): boolean {
  return (
    /withAuth(?:<[^>]+>)?\(/.test(source) ||
    /withOptionalAuth(?:<[^>]+>)?\(/.test(source) ||
    source.includes("getAuth(") ||
    source.includes("checkPermission(")
  )
}

function routeImportsScopedPrisma(source: string): boolean {
  return /import\s*\{[^}]*\bprisma\b[^}]*\}\s*from\s*["']@\/lib\/server\/db["']/.test(source)
}

describe("API route architecture guardrails", () => {
  it("forbids direct app/api imports from raw Prisma client modules", () => {
    const violations = listRouteFiles(ROUTES_ROOT)
      .map((filePath) => {
        const repoPath = toRepoPath(filePath)
        const source = fs.readFileSync(filePath, "utf8")
        const hasViolation = DB_CLIENT_IMPORT_PATTERNS.some((pattern) => pattern.test(source))
        if (!hasViolation && !source.includes('import("@/lib/server/db/client")')) {
          return null
        }

        if (repoPath === "app/api/health/route.ts") {
          return null
        }

        return repoPath
      })
      .filter((value): value is string => value !== null)

    expect(violations).toEqual([])
  })

  it("requires auth guards for routes using request-scoped prisma unless explicitly allowlisted", () => {
    const violations = listRouteFiles(ROUTES_ROOT)
      .map((filePath) => {
        const repoPath = toRepoPath(filePath)
        const source = fs.readFileSync(filePath, "utf8")
        if (!routeImportsScopedPrisma(source)) {
          return null
        }

        if (routeUsesScopedAuth(source)) {
          return null
        }

        if (UNAUTHENTICATED_DB_ROUTE_ALLOWLIST.some((pattern) => pattern.test(repoPath))) {
          return null
        }

        return repoPath
      })
      .filter((value): value is string => value !== null)

    expect(violations).toEqual([])
  })
})

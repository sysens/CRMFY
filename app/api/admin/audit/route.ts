import { NextRequest, NextResponse } from "next/server"
import { Prisma, Role } from "@prisma/client"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { forbidden } from "@/lib/server/responses"
import { requireRole } from "@/lib/server/tenant"

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

const REDACTED_KEYS = new Set(["password", "passwordHash", "token", "secret", "accessToken", "refreshToken", "authorization"])

function sanitizePayload(value: JsonValue, depth: number = 0): JsonValue {
  if (depth > 6) return "[depth-limited]"
  if (typeof value === "string") {
    return value.length > 800 ? `${value.slice(0, 800)}...[truncated]` : value
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizePayload(item, depth + 1))
  }
  if (value && typeof value === "object") {
    const output: JsonObject = {}
    for (const [key, child] of Object.entries(value)) {
      output[key] = REDACTED_KEYS.has(key) ? "[REDACTED]" : sanitizePayload(child as JsonValue, depth + 1)
    }
    return output
  }
  return value
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    requireRole(auth, Role.admin)
  } catch {
    return forbidden("Ruxsat yo'q")
  }

  const workspaceId = auth.workspace.id
  const url = new URL(req.url)
  const limitParam = parseInt(url.searchParams.get("limit") || "50")
  const offsetParam = parseInt(url.searchParams.get("offset") || "0")
  const limit = Math.min(100, Math.max(1, Number.isNaN(limitParam) ? 50 : limitParam))
  const offset = isNaN(offsetParam) ? 0 : Math.max(0, offsetParam)
  const action = url.searchParams.get("action")?.trim()
  const entityType = url.searchParams.get("entityType")?.trim()

  const where: Prisma.AuditLogWhereInput = { workspaceId }
  if (action) where.action = action
  if (entityType) where.entityType = entityType

  const [total, rawLogs] = await prisma.$transaction([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        payload: true,
        ipAddress: true,
        createdAt: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
  ])

  const logs = rawLogs.map((log) => ({
    ...log,
    payload: log.payload ? sanitizePayload(log.payload as JsonValue) : null,
  }))

  return NextResponse.json({ logs, total })
})

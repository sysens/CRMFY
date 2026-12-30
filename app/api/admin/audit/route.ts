import { NextRequest, NextResponse } from "next/server"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { forbidden } from "@/lib/server/responses"
import { requireRole } from "@/lib/server/tenant"
import { Role } from "@/lib/shared/workspace-role"
import {
  isSensitiveKey,
  sanitizeSensitiveJson,
  type RedactableJsonValue,
} from "@/lib/shared/redaction"

const REDACTED_VALUE = "[REDACTED]"
const MAX_REDACTION_DEPTH = 6

type AuditActionFilter = string | { endsWith: string; mode: "insensitive" }

type AuditLogListWhere = {
  workspaceId: string
  OR?: Array<{ action: AuditActionFilter }>
  entityType?: string
}

/**
 * Jurnaldagi amal nomlari bir xil emas: "CREATE" bilan birga "webform.create",
 * "workspace.update" kabilar ham bor, CSV eksportlarning bir qismi esa "READ" deb yozilgan.
 */
function buildActionFilter(action: string): Array<{ action: AuditActionFilter }> {
  return [
    { action },
    { action: { endsWith: `.${action}`, mode: "insensitive" } },
    ...(action === "EXPORT" ? [{ action: "READ" }] : []),
  ]
}

type AuditLogRow = {
  id: string
  action: string
  entityType: string | null
  entityId: string | null
  payload: RedactableJsonValue | null
  ipAddress: string | null
  createdAt: Date
  user: {
    name: string | null
    email: string
  } | null
}

function tryParseStructuredJson(value: string): RedactableJsonValue | null {
  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  const looksStructured =
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))

  if (!looksStructured) {
    return null
  }

  try {
    return JSON.parse(trimmed) as RedactableJsonValue
  } catch {
    return null
  }
}

function getNamedValueKey(
  record: Record<string, RedactableJsonValue>
): string | null {
  for (const key of ["name", "key", "header", "field"]) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) {
      return value
    }
  }

  return null
}

function normalizeSensitiveValue(
  value: RedactableJsonValue,
  depth = 0
): RedactableJsonValue {
  if (depth > MAX_REDACTION_DEPTH) {
    return "[depth-limited]"
  }

  if (typeof value === "string") {
    const parsed = tryParseStructuredJson(value)
    return parsed === null ? value : normalizeSensitiveValue(parsed, depth + 1)
  }

  if (Array.isArray(value)) {
    return value.map((entry) => normalizeSensitiveValue(entry, depth + 1))
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, RedactableJsonValue>
    const headerLikeKey = getNamedValueKey(record)
    const nextRecord: Record<string, RedactableJsonValue> = {}

    for (const [key, child] of Object.entries(record)) {
      if (isSensitiveKey(key)) {
        nextRecord[key] = REDACTED_VALUE
        continue
      }

      if (
        headerLikeKey &&
        isSensitiveKey(headerLikeKey) &&
        (key === "value" || key === "values")
      ) {
        nextRecord[key] = REDACTED_VALUE
        continue
      }

      nextRecord[key] = normalizeSensitiveValue(child, depth + 1)
    }

    return nextRecord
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

  const where: AuditLogListWhere = { workspaceId }
  if (action) where.OR = buildActionFilter(action)
  if (entityType) where.entityType = entityType

  const [total, rawLogs] = (await prisma.$transaction([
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
      // Bitta tranzaksiyadagi yozuvlarning vaqti bir xil — sahifalar orasida takrorlanmasin
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      skip: offset,
    }),
  ])) as [number, AuditLogRow[]]

  const logs = rawLogs.map((log: AuditLogRow) => ({
    ...log,
    payload: log.payload
      ? sanitizeSensitiveJson(normalizeSensitiveValue(log.payload as RedactableJsonValue))
      : null,
  }))

  return NextResponse.json({ logs, total })
})

import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { forbidden, jsonSuccess } from "@/lib/server/responses"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { CHANNEL_PROVIDER, type ChannelProvider } from "@/lib/constants"
import {
  isSensitiveKey,
  sanitizeSensitiveJson,
  type RedactableJsonValue,
} from "@/lib/shared/redaction"

const REDACTED_VALUE = "[REDACTED]"
const MAX_REDACTION_DEPTH = 6
const WEBHOOK_PROVIDERS: readonly ChannelProvider[] = [
  CHANNEL_PROVIDER.TELEGRAM,
  CHANNEL_PROVIDER.WHATSAPP,
  CHANNEL_PROVIDER.INSTAGRAM,
  CHANNEL_PROVIDER.FACEBOOK,
  CHANNEL_PROVIDER.TIKTOK,
]

type WebhookLogWhere = {
  workspaceId: string
  provider?: ChannelProvider
  status?: string | { in: string[] }
  OR?: Array<
    | { externalEventId: { contains: string; mode: "insensitive" } }
    | { message: { contains: string; mode: "insensitive" } }
  >
}

interface WebhookLogRow {
  id: string
  workspaceId: string
  provider: ChannelProvider
  externalEventId: string
  status: string
  deduped: boolean
  message: string | null
  metadata: RedactableJsonValue | null
  createdAt: Date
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

function normalizeWebhookStatusFilter(status: string | null): string[] | null {
  if (!status || status === "all") return null

  const normalized = status.trim().toLowerCase()
  switch (normalized) {
    case "success":
    case "processed":
      return ["processed"]
    case "error":
    case "failed":
      return ["failed"]
    default:
      return [status]
  }
}

function isWebhookProvider(value: string): value is ChannelProvider {
  return WEBHOOK_PROVIDERS.includes(value as ChannelProvider)
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return forbidden("Ruxsat yo'q")
  }

  const workspaceId = auth.workspace.id
  const url = new URL(req.url)
  const limitParam = parseInt(url.searchParams.get("limit") || "50")
  const offsetParam = parseInt(url.searchParams.get("offset") || "0")
  const limit = Math.min(100, Math.max(1, Number.isNaN(limitParam) ? 50 : limitParam))
  const offset = Number.isNaN(offsetParam) ? 0 : Math.max(0, offsetParam)
  const providerParam = url.searchParams.get("provider")?.trim()
  const statusValues = normalizeWebhookStatusFilter(url.searchParams.get("status"))
  const query = url.searchParams.get("q")?.trim()

  const where: WebhookLogWhere = { workspaceId }
  if (providerParam && isWebhookProvider(providerParam)) {
    where.provider = providerParam
  }
  if (statusValues) {
    where.status = statusValues.length === 1 ? statusValues[0] : { in: statusValues }
  }
  if (query) {
    where.OR = [
      { externalEventId: { contains: query, mode: "insensitive" } },
      { message: { contains: query, mode: "insensitive" } },
    ]
  }

  const includeWebhookLogs =
    !providerParam || providerParam === "all" || isWebhookProvider(providerParam)
  const includeFormSubmissions =
    (!providerParam || providerParam === "form" || providerParam === "all") &&
    (!statusValues || statusValues.includes("processed"))

  const [logTotal, rawLogs] = includeWebhookLogs
    ? await Promise.all([
        prisma.webhookLog.count({ where }),
        prisma.webhookLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take: limit,
          skip: offset,
        }),
      ])
    : [0, [] as WebhookLogRow[]]

  const formWhere = query
    ? {
        workspaceId,
        OR: [
          { id: { contains: query, mode: "insensitive" as const } },
          { webform: { name: { contains: query, mode: "insensitive" as const } } },
        ],
      }
    : { workspaceId }

  const [formTotal, formRows] = includeFormSubmissions
    ? await Promise.all([
        prisma.webformSubmission.count({ where: formWhere }),
        prisma.webformSubmission.findMany({
          where: formWhere,
          orderBy: { createdAt: "desc" },
          take: limit,
          skip: offset,
        }),
      ])
    : [0, [] as Array<never>]

  const logs = (rawLogs as WebhookLogRow[]).map((log: WebhookLogRow) => ({
    ...log,
    metadata: log.metadata
      ? sanitizeSensitiveJson(normalizeSensitiveValue(log.metadata), {
          maxStringLength: 400,
          maxArrayLength: 25,
        })
      : null,
  }))

  // Webform submissionlarni xuddi shu WebhookLog shaklida qaytaramiz, shunda
  // UI bitta jadvalda chat va form webhook'larini ko'rsata oladi.
  const formLogs = (formRows as Array<{
    id: string
    workspaceId: string
    webformId: string
    payloadJson: RedactableJsonValue | null
    createdAt: Date
  }>).map((row) => ({
    id: `webform:${row.id}`,
    workspaceId: row.workspaceId,
    provider: "form" as const,
    externalEventId: row.id,
    status: "processed",
    deduped: false,
    message: null,
    metadata: row.payloadJson
      ? sanitizeSensitiveJson(normalizeSensitiveValue(row.payloadJson), {
          maxStringLength: 400,
          maxArrayLength: 25,
        })
      : null,
    createdAt: row.createdAt,
  }))

  const combined = [...logs, ...formLogs]
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .slice(0, limit)

  return jsonSuccess({ logs: combined, total: logTotal + formTotal })
})

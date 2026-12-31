import { Prisma } from "@prisma/client"
import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { escapeLikePattern } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import { forbidden, jsonSuccess } from "@/lib/server/responses"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { CHANNEL_PROVIDER, type ChannelProvider } from "@/lib/constants"
import {
  isSensitiveKey,
  sanitizeSensitiveJson,
  SENSITIVE_KEY_PATTERNS,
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

interface LogKey {
  id: string
  createdAt: Date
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
    // Kanallar jurnalga turlicha yozadi: Zernio "received", takroriy hodisalar "deduped", xatolar "error"
    case "success":
    case "processed":
      return ["processed", "received", "deduped"]
    case "error":
    case "failed":
      return ["failed", "error"]
    default:
      return [status]
  }
}

function isWebhookProvider(value: string): value is ChannelProvider {
  return WEBHOOK_PROVIDERS.includes(value as ChannelProvider)
}

/** Forma arizalari: qidiruv ID, forma nomi va yuborilgan qiymatlar (ism, telefon...) bo'yicha ishlaydi. */
async function findFormSubmissionKeys(
  workspaceId: string,
  query: string | undefined,
  take: number
): Promise<[number, LogKey[]]> {
  // Maydon nomlari formaga qarab o'zgaradi, Prisma esa JSON qiymatlaridan faqat aniq yo'l bo'yicha qidiradi.
  // Javobda yashiriladigan maydonlar (captcha tokeni, parol...) qidiruvda ham qatnashmaydi.
  const needle = Prisma.sql`lower(${query ?? ""}::text)`
  const source = Prisma.sql`
    FROM "WebformSubmission" s
    JOIN "Webform" w ON w."id" = s."webformId"
    WHERE s."workspaceId" = ${workspaceId}
    ${query
      ? Prisma.sql`AND (
          strpos(lower(s."id"), ${needle}) > 0
          OR strpos(lower(w."name"), ${needle}) > 0
          OR EXISTS (
            SELECT 1
            FROM jsonb_each_text(
              CASE WHEN jsonb_typeof(s."payloadJson") = 'object' THEN s."payloadJson" ELSE '{}'::jsonb END
            ) AS field
            WHERE regexp_replace(lower(field.key), '[^a-z0-9]', '', 'g') !~ ${SENSITIVE_KEY_PATTERNS.join("|")}
              AND strpos(lower(field.value), ${needle}) > 0
          )
        )`
      : Prisma.empty}
  `

  const [countRows, keys] = await Promise.all([
    prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`SELECT COUNT(*)::int AS "count" ${source}`),
    prisma.$queryRaw<LogKey[]>(Prisma.sql`
      SELECT s."id", s."createdAt" ${source}
      ORDER BY s."createdAt" DESC, s."id" DESC
      LIMIT ${take}
    `),
  ])

  return [countRows[0]?.count ?? 0, keys]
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
    const text = { contains: escapeLikePattern(query), mode: "insensitive" as const }
    where.OR = [
      { externalEventId: text },
      { message: text },
    ]
  }

  const includeWebhookLogs =
    !providerParam || providerParam === "all" || isWebhookProvider(providerParam)
  const includeFormSubmissions =
    (!providerParam || providerParam === "form" || providerParam === "all") &&
    (!statusValues || statusValues.includes("processed"))

  // Ikkala manbadan sahifa oxirigacha bo'lgan yengil kalitlar o'qiladi, birlashtirib saralanadi va
  // faqat shu sahifaning to'liq yozuvlari yuklanadi — manbalar alohida `skip` qilinsa yozuvlar tushib qoladi.
  // shortcut: chuqur sahifada offset+limit ta kalit o'qiladi, sekinlashsa kursorli sahifalashga o'tkazing
  const keyLimit = offset + limit

  const [logTotal, logKeys]: [number, LogKey[]] = includeWebhookLogs
    ? await Promise.all([
        prisma.webhookLog.count({ where }),
        prisma.webhookLog.findMany({
          where,
          select: { id: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: keyLimit,
        }),
      ])
    : [0, []]

  const [formTotal, formKeys] = includeFormSubmissions
    ? await findFormSubmissionKeys(workspaceId, query, keyLimit)
    : [0, []]

  const pageKeys = [
    ...logKeys.map((key) => ({ ...key, isForm: false })),
    ...formKeys.map((key) => ({ ...key, isForm: true })),
  ]
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .slice(offset, offset + limit)

  const logIds = pageKeys.filter((key) => !key.isForm).map((key) => key.id)
  const formIds = pageKeys.filter((key) => key.isForm).map((key) => key.id)

  const [rawLogs, formRows] = await Promise.all([
    logIds.length > 0
      ? prisma.webhookLog.findMany({ where: { id: { in: logIds }, workspaceId } })
      : [],
    formIds.length > 0
      ? prisma.webformSubmission.findMany({ where: { id: { in: formIds }, workspaceId } })
      : [],
  ])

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

  const rowsById = new Map([...logs, ...formLogs].map((row) => [row.id, row]))
  const combined = pageKeys.flatMap((key) => {
    const row = rowsById.get(key.isForm ? `webform:${key.id}` : key.id)
    return row ? [row] : []
  })

  return jsonSuccess({ logs: combined, total: logTotal + formTotal })
})

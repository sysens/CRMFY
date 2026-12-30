import { prisma } from "../db"
import type { DealContext } from "./types"
import { renderAutomationTemplate } from "./templates"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { InputJsonValue } from "@prisma/client/runtime/client"

export type ParsedFieldValue = string | number | boolean | null
export type ParsedFieldMap = Record<string, ParsedFieldValue>

export const TIMELINE_ENTITY_DEAL = "deal"
export const TIMELINE_ENTITY_CONTACT = "contact"

export function toPrismaJson(value: Exclude<JsonValue, null>): InputJsonValue {
  return value as InputJsonValue
}

function parseScalarValue(rawValue: string): ParsedFieldValue {
  const value = rawValue.trim()
  if (value === "") return ""
  if (value.toLowerCase() === "null") return null
  if (value.toLowerCase() === "true") return true
  if (value.toLowerCase() === "false") return false

  // Faqat aynan shu ko'rinishda qayta yoziladigan son songa aylanadi: "0901234567" yoki "007" matn bo'lib qoladi.
  const numericValue = Number(value)
  return String(numericValue) === value && Number.isFinite(numericValue) ? numericValue : value
}

export function parseKeyValueText(text: string | undefined): ParsedFieldMap {
  if (!text) return {}

  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .reduce<ParsedFieldMap>((fields, line) => {
      const separatorIndex = line.indexOf("=")
      if (separatorIndex <= 0) return fields
      const key = line.slice(0, separatorIndex).trim()
      if (!key) return fields
      fields[key] = parseScalarValue(line.slice(separatorIndex + 1))
      return fields
    }, {})
}

export function renderParsedFieldMap(fields: ParsedFieldMap, deal: DealContext): ParsedFieldMap {
  const rendered: ParsedFieldMap = {}
  for (const [key, value] of Object.entries(fields)) {
    rendered[key] = typeof value === "string" ? renderAutomationTemplate(value, deal) : value
  }
  return rendered
}

export function fieldMapToJsonObject(fields: ParsedFieldMap): JsonObject {
  const object: JsonObject = {}
  for (const [key, value] of Object.entries(fields)) {
    object[key] = value
  }
  return object
}

export async function ensureWorkspaceUserIds(workspaceId: string, userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return []
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      userId: { in: userIds },
    },
    select: { userId: true },
  })
  const allowed = new Set(members.map((member) => member.userId))
  return userIds.filter((userId) => allowed.has(userId))
}

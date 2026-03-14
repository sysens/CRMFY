import { prisma } from "./db"
import { logger } from "./logger"
import { getIP } from "./rate-limit"
import type { InputJsonValue } from "@prisma/client/runtime/library"

export type JsonValue = InputJsonValue
export type AuditPayload = Record<string, unknown>

export interface AuditLogParams {
  workspaceId: string
  userId?: string
  action: string
  entityType?: string
  entityId?: string
  payload?: AuditPayload
  oldData?: AuditPayload
  newData?: AuditPayload
  req?: Request
}

interface FieldDiff {
  old: unknown
  new: unknown
}

function calculateDiff(oldData: AuditPayload | undefined, newData: AuditPayload | undefined): Record<string, FieldDiff> | null {
  if (!oldData || !newData) return null
  
  const diff: Record<string, FieldDiff> = {}
  const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)])
  
  const skipFields = ["passwordHash", "createdAt", "updatedAt", "id"]

  for (const key of allKeys) {
    if (skipFields.includes(key)) continue
    
    if (JSON.stringify(oldData[key]) !== JSON.stringify(newData[key])) {
      diff[key] = {
        old: oldData[key],
        new: newData[key]
      }
    }
  }
  
  return Object.keys(diff).length > 0 ? diff : null
}

export async function recordAuditLog(params: AuditLogParams) {
  try {
    const ipAddress = params.req ? getIP(params.req) : "unknown"
    const userAgent = params.req?.headers.get("user-agent") || "unknown"

    let finalPayload: AuditPayload = params.payload || {}
    
    if (params.oldData && params.newData) {
      const diff = calculateDiff(params.oldData, params.newData)
      if (diff) {
        finalPayload = { ...finalPayload, diff }
      }
    }

    return await prisma.auditLog.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        payload: finalPayload as InputJsonValue,
        ipAddress,
        userAgent,
      },
    })
  } catch (error) {
    logger.error({ err: error }, "Failed to record audit log")
  }
}

import { prisma } from "./db"
import { logger } from "./logger"
import { getIP } from "./rate-limit"
import type { TransactionClient } from "./db/transaction-client"
import type { InputJsonValue } from "@prisma/client/runtime/library"

export type AuditPayload = Record<string, unknown>
type AuditLogRecord = Awaited<ReturnType<typeof prisma.auditLog.create>>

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
  ipAddress?: string
  userAgent?: string | null
}

export type AuditDbClient = TransactionClient | typeof prisma

export interface AuditLogOptions {
  db?: AuditDbClient
  strict?: boolean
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

export enum AuditAction {
  CREATE = "CREATE",
  UPDATE = "UPDATE",
  DELETE = "DELETE",
  RESTORE = "RESTORE",
  PURGE = "PURGE",
  LOGIN = "LOGIN",
  LOGOUT = "LOGOUT",
  EXPORT = "EXPORT",
  READ = "READ",
}

export async function recordAuditLog(
  params: AuditLogParams,
  options: AuditLogOptions = {}
): Promise<AuditLogRecord | null> {
  try {
    const ipAddress = params.ipAddress || (params.req ? getIP(params.req) : "unknown")
    const userAgent = params.userAgent || params.req?.headers.get("user-agent") || "unknown"
    const db = options.db ?? prisma

    let finalPayload: AuditPayload = params.payload || {}
    
    if (params.oldData && params.newData) {
      const diff = calculateDiff(params.oldData, params.newData)
      if (diff) {
        finalPayload = { ...finalPayload, diff }
      }
    }

    return await db.auditLog.create({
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
    if (options.strict) {
      throw error
    }
    return null
  }
}

export async function createAuditLog(
  params: AuditLogParams,
  options: AuditLogOptions = {}
) {
  return recordAuditLog(params, options)
}

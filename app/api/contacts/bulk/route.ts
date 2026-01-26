import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { checkPermission } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { checkApiRateLimit, getIP } from "@/lib/server/rate-limit"

const MAX_BULK_ITEMS = 100

const bulkUpdateSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  ownerId: z.string().optional(),
  leadSourceId: z.string().optional(),
})

const bulkDeleteSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
})

export async function PATCH(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkApiRateLimit(`bulk:${ip}`)
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: "Too many requests", retryAfter: rateLimitResult.retryAfter },
      { status: 429, headers: { 'Retry-After': String(rateLimitResult.retryAfter || 60) } }
    )
  }

  const check = await checkPermission(req, "contacts:edit_all")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  const parsed = bulkUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { ids, ownerId, leadSourceId } = parsed.data
  if (!auth || !auth.workspace || !auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const workspaceId = auth.workspace.id

  const data: { ownerId?: string | null; leadSourceId?: string | null } = {}
  if (ownerId !== undefined) data.ownerId = ownerId
  if (leadSourceId !== undefined) data.leadSourceId = leadSourceId

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No changes provided" }, { status: 400 })
  }

  const result = await prisma.contact.updateMany({
    where: {
      id: { in: ids },
      workspaceId,
    },
    data,
  })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "contact",
    entityId: "bulk",
    payload: { ids, data },
    userId: auth.user.id,
    workspaceId,
  })

  return NextResponse.json({ count: result.count })
}

export async function DELETE(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkApiRateLimit(`bulk:${ip}`)
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: "Too many requests", retryAfter: rateLimitResult.retryAfter },
      { status: 429, headers: { 'Retry-After': String(rateLimitResult.retryAfter || 60) } }
    )
  }

  const check = await checkPermission(req, "contacts:delete_all")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  const parsed = bulkDeleteSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { ids } = parsed.data
  if (!auth || !auth.workspace || !auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const workspaceId = auth.workspace.id
  const timestamp = Date.now()

  // We can't use updateMany for complex updates like email/phone prefixing in Prisma easily without a raw query or loop.
  // But for simple soft delete it works. However, to avoid conflicts, we might need a loop or raw SQL.
  // Let's use a loop for safety since we want to prefix email/phone.
  
  const contacts = await prisma.contact.findMany({
    where: { id: { in: ids }, workspaceId, deletedAt: null },
    select: { id: true, email: true, phone: true }
  })

  const results = await Promise.all(contacts.map(contact => 
    prisma.contact.update({
      where: { id: contact.id },
      data: {
        deletedAt: new Date(),
        email: contact.email ? `__deleted_${timestamp}_${contact.email}` : contact.email,
        phone: contact.phone ? `__deleted_${timestamp}_${contact.phone}` : contact.phone,
      }
    })
  ))

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "contact",
    entityId: "bulk",
    payload: { ids },
    userId: auth.user.id,
    workspaceId,
  })

  return NextResponse.json({ count: results.length })
}

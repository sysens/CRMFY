import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { checkPermission } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
const MAX_BULK_ITEMS = 100

const bulkUpdateSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  ownerId: z.string().optional(),
  leadSourceId: z.string().optional(),
})

const bulkDeleteSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
})

interface BulkDeleteContactRow {
  id: string
}

export async function PATCH(req: NextRequest) {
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

  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids is required" }, { status: 400 })
  }

  if (ownerId !== undefined) {
    const ownerMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ownerId,
        },
      },
      select: { userId: true },
    })
    if (!ownerMembership) {
      return NextResponse.json({ error: "Owner not in workspace" }, { status: 400 })
    }
  }

  if (leadSourceId !== undefined) {
    const source = await prisma.leadSource.findFirst({
      where: { id: leadSourceId, workspaceId },
      select: { id: true },
    })
    if (!source) {
      return NextResponse.json({ error: "Lead source not found" }, { status: 400 })
    }
  }

  const data: { ownerId?: string | null; leadSourceId?: string | null } = {}
  if (ownerId !== undefined) data.ownerId = ownerId
  if (leadSourceId !== undefined) data.leadSourceId = leadSourceId

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No changes provided" }, { status: 400 })
  }

  const result = await prisma.contact.updateMany({
    where: {
      id: { in: uniqueIds },
      workspaceId,
    },
    data,
  })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "contact",
    entityId: "bulk",
    payload: { ids: uniqueIds, data },
    userId: auth.user.id,
    workspaceId,
  })

  return NextResponse.json({ count: result.count })
}

export async function DELETE(req: NextRequest) {
  const check = await checkPermission(req, "contacts:delete_all")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  const parsed = bulkDeleteSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids is required" }, { status: 400 })
  }
  if (!auth || !auth.workspace || !auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const workspaceId = auth.workspace.id

  const contacts = (await prisma.contact.findMany({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
    select: { id: true }
  })) as BulkDeleteContactRow[]

  const results = await Promise.all(contacts.map((contact: BulkDeleteContactRow) =>
    prisma.contact.delete({
      where: { id: contact.id, workspaceId },
    })
  ))

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "contact",
    entityId: "bulk",
    payload: { ids: uniqueIds },
    userId: auth.user.id,
    workspaceId,
  })

  return NextResponse.json({ count: results.length })
}

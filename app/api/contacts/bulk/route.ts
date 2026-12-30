import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { checkPermission } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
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
    return NextResponse.json({ error: "Kiritilgan ma'lumotlar noto'g'ri", issues: parsed.error.flatten() }, { status: 400 })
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
      return NextResponse.json({ error: "Tanlangan mas'ul endi xodimlar ro'yxatida yo'q" }, { status: 400 })
    }
  }

  if (leadSourceId !== undefined) {
    const source = await prisma.leadSource.findFirst({
      where: { id: leadSourceId, workspaceId },
      select: { id: true },
    })
    if (!source) {
      return NextResponse.json({ error: "Lid manbasi topilmadi" }, { status: 400 })
    }
  }

  const data: { ownerId?: string | null; leadSourceId?: string | null } = {}
  if (ownerId !== undefined) data.ownerId = ownerId
  if (leadSourceId !== undefined) data.leadSourceId = leadSourceId

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No changes provided" }, { status: 400 })
  }

  const contacts = await prisma.contact.findMany({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true, leadSourceId: true },
  })
  // Tarixga faqat qiymati haqiqatan o'zgarganlar yoziladi (bitta mijozni tahrirlashdagi hodisa bilan bir xil)
  const events = contacts.flatMap((contact) => {
    const fields = (["ownerId", "leadSourceId"] as const).filter(
      (field) => data[field] !== undefined && data[field] !== contact[field]
    )
    return fields.length === 0
      ? []
      : [{
          workspaceId,
          entityType: TimelineEntityType.contact,
          entityId: contact.id,
          type: "contact.updated",
          payloadJson: { fields },
        }]
  })

  const result = await prisma.$transaction(async (tx: TransactionClient) => {
    const updated = await tx.contact.updateMany({
      where: { id: { in: contacts.map((contact) => contact.id) }, workspaceId, deletedAt: null },
      data,
    })
    await tx.timelineEvent.createMany({ data: events })
    return updated
  })
  await invalidateEntityCache("contacts", workspaceId)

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
    return NextResponse.json({ error: "Kiritilgan ma'lumotlar noto'g'ri", issues: parsed.error.flatten() }, { status: 400 })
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

  const contactIds = contacts.map((contact: BulkDeleteContactRow) => contact.id)
  const userId = auth.user.id
  const deletedAt = new Date()

  // Soft delete (savatchaga) — bitta tranzaksiyada. Hard delete Restrict FK'lar (bitim, lid,
  // vazifa, izoh, suhbat) sababli 500 va qisman o'chirishga olib kelardi.
  const count = contactIds.length === 0
    ? 0
    : await prisma.$transaction(async (tx: TransactionClient) => {
        const result = await tx.contact.updateMany({
          where: { id: { in: contactIds }, workspaceId, deletedAt: null },
          data: { deletedAt },
        })

        await tx.timelineEvent.createMany({
          data: contactIds.map((contactId) => ({
            workspaceId,
            entityType: TimelineEntityType.contact,
            entityId: contactId,
            type: "deleted",
            payloadJson: { deletedAt: deletedAt.toISOString(), soft: true, via: "bulk" },
          })),
        })

        await createAuditLog(
          {
            action: AuditAction.DELETE,
            entityType: "contact",
            entityId: "bulk",
            payload: { ids: contactIds, soft: true },
            userId,
            workspaceId,
          },
          { db: tx, strict: true }
        )

        return result.count
      })

  await invalidateEntityCache("contacts", workspaceId)
  // Kontaktning vazifalari ham sanoqdan chiqadi
  await bumpDashboardCacheVersion(workspaceId)

  return NextResponse.json({ count })
}

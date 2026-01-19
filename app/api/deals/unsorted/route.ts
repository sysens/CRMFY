import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"

const acceptSchema = z.object({
  dealId: z.string().min(1),
  pipelineId: z.string().min(1),
  stageId: z.string().min(1),
  ownerId: z.string().optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const deals = await prisma.deal.findMany({
    where: {
      workspaceId: auth.workspace.id,
      isUnsorted: true,
      deletedAt: null,
    },
    include: {
      contact: true,
      conversations: {
        take: 1,
        orderBy: { lastMessageAt: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({ deals })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const parsed = acceptSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { dealId, pipelineId, stageId, ownerId } = parsed.data

  const deal = await prisma.deal.findFirst({
    where: { id: dealId, workspaceId: auth.workspace.id, isUnsorted: true },
  })

  if (!deal) {
    return NextResponse.json({ error: "Unsorted deal not found" }, { status: 404 })
  }

  const updatedDeal = await prisma.deal.update({
    where: { id: dealId },
    data: {
      isUnsorted: false,
      pipelineId,
      stageId,
      ownerId: ownerId ?? auth.user.id,
    },
  })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "deal",
    entityId: dealId,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: { action: "accept_unsorted", pipelineId, stageId },
  })

  return NextResponse.json({ deal: updatedDeal })
}

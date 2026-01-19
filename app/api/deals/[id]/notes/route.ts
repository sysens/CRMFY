import { TimelineEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { recordTimelineEvent } from "@/lib/server/events"

const createSchema = z.object({
  body: z.string().trim().min(1),
})

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const deal = await prisma.deal.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const notes = await prisma.note.findMany({
    where: { dealId: deal.id, workspaceId: auth.workspace.id },
    include: { author: true },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({ notes })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { id } = await params
  const deal = await prisma.deal.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const note = await prisma.note.create({
    data: {
      workspaceId: auth.workspace.id,
      dealId: deal.id,
      contactId: deal.contactId ?? undefined,
      authorId: auth.user.id,
      body: parsed.data.body,
    },
    include: { author: true },
  })

  await recordTimelineEvent({
    workspaceId: auth.workspace.id,
    entityType: TimelineEntityType.deal,
    entityId: deal.id,
    type: "deal.note_created",
    payload: { noteId: note.id, body: note.body },
  })

  return NextResponse.json({ note })
}

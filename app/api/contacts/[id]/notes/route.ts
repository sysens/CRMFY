import { TimelineEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { recordTimelineEvent } from "@/lib/server/events"

const createSchema = z.object({
  body: z.string().trim().min(1),
})

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const contact = await prisma.contact.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const notes = await prisma.note.findMany({
    where: { contactId: contact.id, workspaceId: auth.workspace.id },
    include: { author: true },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({ notes })
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const contact = await prisma.contact.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const note = await prisma.note.create({
    data: {
      workspaceId: auth.workspace.id,
      contactId: contact.id,
      authorId: auth.user.id,
      body: parsed.data.body,
    },
    include: { author: true },
  })

    await recordTimelineEvent({
      workspaceId: auth.workspace.id,
      entityType: TimelineEntityType.contact,
      entityId: contact.id,
      type: "contact.note_created",
      payload: { noteId: note.id, body: note.body },
    })

  return NextResponse.json({ note })
}

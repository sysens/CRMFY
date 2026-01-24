import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { noteService } from "@/lib/server/services"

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

  const notes = await noteService.list({
    workspaceId: auth.workspace.id,
    dealId: deal.id,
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

  const note = await noteService.create({
    workspaceId: auth.workspace.id,
    dealId: deal.id,
    contactId: deal.contactId ?? undefined,
    authorId: auth.user.id,
    body: parsed.data.body,
  })

  return NextResponse.json({ note })
}

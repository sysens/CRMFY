import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAuth } from "@/lib/server/auth"
import { internalMessageService } from "@/lib/server/services"

const internalMessageSchema = z.object({
  body: z.string().min(1, "Message body is required").max(10000),
  mentions: z.array(z.string()).max(50).optional(),
})

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const messages = await internalMessageService.list({
    workspaceId: auth.workspace.id,
    contactId: id,
  })

  return NextResponse.json({ messages })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const rawBody = await req.json().catch(() => null)
  
  const parsed = internalMessageSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { body, mentions } = parsed.data

  const message = await internalMessageService.create({
    workspaceId: auth.workspace.id,
    contactId: id,
    authorId: auth.user.id,
    body,
    mentions,
  }, auth.user.name || auth.user.email)

  return NextResponse.json({ message })
}

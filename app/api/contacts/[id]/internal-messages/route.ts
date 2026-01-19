import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

const internalMessageSchema = z.object({
  body: z.string().min(1, "Message body is required").max(10000),
  mentions: z.array(z.string()).max(50).optional(),
})

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const messages = await prisma.internalMessage.findMany({
    where: {
      contactId: id,
      workspaceId: auth.workspace.id,
    },
    include: {
      author: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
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

  const message = await prisma.internalMessage.create({
    data: {
      body,
      mentions: mentions || [],
      contactId: id,
      authorId: auth.user.id,
      workspaceId: auth.workspace.id,
    },
    include: {
      author: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
        },
      },
      contact: {
        select: { name: true }
      }
    },
  })

  // Create notifications for mentions
  if (mentions && mentions.length > 0) {
    const mentionedUsers = await prisma.user.findMany({
      where: {
        id: { in: mentions },
        memberships: { some: { workspaceId: auth.workspace.id } }
      }
    })

    for (const user of mentionedUsers) {
      if (user.id === auth.user.id) continue // Don't notify self

      await prisma.notification.create({
        data: {
          workspaceId: auth.workspace.id,
          userId: user.id,
          type: "mention",
          title: "Sizni belgilashdi",
          body: `${auth.user.name || auth.user.email} sizni "${message.contact?.name || 'kontakt'}" kontakti izohida belgiladi`,
          link: `/contacts?id=${id}`
        }
      })
    }
  }

  return NextResponse.json({ message })
}

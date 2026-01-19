import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(req.url)
  const q = url.searchParams.get("q")
  if (!q || q.length < 3) {
    return NextResponse.json({ messages: [] })
  }

  const messages = await prisma.message.findMany({
    where: {
      workspaceId: auth.workspace.id,
      deletedAt: null,
      text: {
        search: q.split(' ').join(' & '), // Basic tsquery format
      },
    },
    include: {
      conversation: {
        include: {
          contact: true,
          channelAccount: true,
        }
      }
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 50,
  })

  // Fallback for non-TS search if result is empty and query is short or has special chars
  if (messages.length === 0) {
    const fallback = await prisma.message.findMany({
      where: {
        workspaceId: auth.workspace.id,
        deletedAt: null,
        text: { contains: q, mode: 'insensitive' },
      },
      include: {
        conversation: {
          include: {
            contact: true,
            channelAccount: true,
          }
        }
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 50,
    })
    return NextResponse.json({ messages: fallback })
  }

  return NextResponse.json({ messages })
}

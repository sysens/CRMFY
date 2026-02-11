import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { Provider } from "@prisma/client"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId: auth.workspace.id,
      provider: Provider.tiktok,
      userId: auth.session.userId,
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
    },
  })

  return NextResponse.json({ accounts })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const id = searchParams.get("id")

  if (!id) {
    return NextResponse.json({ error: "ID topilmadi" }, { status: 400 })
  }

  const deleted = await prisma.channelAccount.deleteMany({
    where: {
      id,
      workspaceId: auth.workspace.id,
      userId: auth.session.userId,
    },
  })

  if (deleted.count === 0) {
    return NextResponse.json({ error: "TikTok akkaunt topilmadi" }, { status: 404 })
  }

  return NextResponse.json({ ok: true })
}

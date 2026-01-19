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

  await prisma.channelAccount.delete({
    where: {
      id,
      workspaceId: auth.workspace.id,
      userId: auth.session.userId,
    },
  })

  return NextResponse.json({ ok: true })
}

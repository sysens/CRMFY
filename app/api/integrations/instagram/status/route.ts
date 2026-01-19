import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { Provider, Role } from "@prisma/client"
import { requireRole } from "@/lib/server/tenant"

export async function GET(req: NextRequest) {
  try {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        userId: auth.session.userId,
        provider: Provider.instagram,
      },
      orderBy: { createdAt: "desc" },
    })

    if (!account) {
      return NextResponse.json({ account: null }, { status: 200 })
    }

    const creds = account.credentials as { username?: string; instagramAccountId?: string; pageId?: string } | null

    return NextResponse.json({
      account: {
        id: account.id,
        name: account.name,
        status: account.status,
        externalId: account.externalId,
        username: creds?.username,
        createdAt: account.createdAt.toISOString(),
      },
    })
  } catch (err) {
    console.error("Instagram status error:", err)
    return NextResponse.json({ error: "Serverda xatolik" }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    requireRole(auth, Role.admin)

    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        userId: auth.session.userId,
        provider: Provider.instagram,
      },
    })

    if (!account) {
      return NextResponse.json({ error: "Instagram akkaunt topilmadi" }, { status: 404 })
    }

    await prisma.channelAccount.delete({
      where: { id: account.id },
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("Instagram disconnect error:", err)
    return NextResponse.json({ error: "Serverda xatolik" }, { status: 500 })
  }
}

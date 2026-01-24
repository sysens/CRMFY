import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { getConnectedClient, getMe } from "@/lib/server/telegram-client"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      provider: Provider.telegram,
    },
    include: {
      telegramSession: true,
    },
  })

  if (!account) {
    return NextResponse.json({ account: null }, { status: 404 })
  }

  let connectedUser = null
  let isOnline = false

  if ((account.status === "connected" || account.status === "active") && account.telegramSession) {
    try {
      try {
        isOnline = true // Assume online if session exists, service manages real status
        const me = await getMe(account.id)
        if (me) {
          connectedUser = {
            id: me.id?.toString(),
            username: me.username,
            firstName: me.firstName,
            lastName: me.lastName,
            phone: me.phone,
          }
        }
      } catch (error) {
        console.error("Error getting connected user info:", error)
      }
    } catch (error) {
      console.error("Error getting connected user:", error)
    }
  }

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      status: account.status,
      createdAt: account.createdAt,
    },
    telegramSession: account.telegramSession
      ? {
        phone: account.telegramSession.phone,
        status: account.telegramSession.status,
        connectedUsername: account.telegramSession.connectedUsername,
        connectedFirstName: account.telegramSession.connectedFirstName,
        lastSyncAt: account.telegramSession.lastSyncAt,
      }
      : null,
    connectedUser,
    isOnline,
  })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      provider: Provider.telegram,
    },
  })

  if (!account) {
    return NextResponse.json({ error: "Telegram akkaunt topilmadi" }, { status: 404 })
  }

  await prisma.telegramSession.deleteMany({
    where: { channelAccountId: account.id },
  })

  await prisma.channelAccount.delete({
    where: { id: account.id },
  })

  return NextResponse.json({ success: true })
}

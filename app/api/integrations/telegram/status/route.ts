import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { redis } from "@/lib/server/redis"
import { requireRole } from "@/lib/server/tenant"
import { getMe, disconnectTelegramClient } from "@/lib/server/telegram-client"
import { logger } from "@/lib/server/logger"

const REDIS_KEY_PREFIX = "tg_client:"
const REDIS_SESSION_ID_PREFIX = "tg_session_id:"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  let account = await prisma.channelAccount.findFirst({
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

  if (account.status === "pending_code" || account.status === "pending_2fa") {
    const pendingTtlMs = 10 * 60 * 1000
    const pendingUpdatedAt = account.telegramSession?.updatedAt
    const redisSession = await redis.get(`${REDIS_KEY_PREFIX}${account.id}`)
    const redisSessionId = await redis.get(`${REDIS_SESSION_ID_PREFIX}${account.id}`)

    const isStalePending =
      pendingUpdatedAt ? Date.now() - new Date(pendingUpdatedAt).getTime() > pendingTtlMs : false

    if ((!redisSession && !redisSessionId) || isStalePending) {
      await prisma.channelAccount.update({
        where: { id: account.id },
        data: { status: "disconnected" },
      })

      if (account.telegramSession) {
        await prisma.telegramSession.update({
          where: { channelAccountId: account.id },
          data: { status: "disconnected" },
        })
      }

      await redis.del(`${REDIS_KEY_PREFIX}${account.id}`)
      await redis.del(`${REDIS_SESSION_ID_PREFIX}${account.id}`)

      account = {
        ...account,
        status: "disconnected",
        telegramSession: account.telegramSession
          ? { ...account.telegramSession, status: "disconnected" }
          : account.telegramSession,
      }
    }
  }

  let connectedUser = null
  let isOnline = false

  if ((account.status === "connected" || account.status === "active") && account.telegramSession) {
    try {
      isOnline = true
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
      logger.error({ error, accountId: account.id }, "Error getting connected user info")
      const message = error instanceof Error ? error.message : ""
      isOnline = false

      if (message.includes("Client not found") || message.includes("AUTH_KEY_UNREGISTERED")) {
        await prisma.channelAccount.update({
          where: { id: account.id },
          data: { status: "disconnected" },
        })

        if (account.telegramSession) {
          await prisma.telegramSession.update({
            where: { channelAccountId: account.id },
            data: { status: "disconnected" },
          })
        }

        await redis.del(`${REDIS_KEY_PREFIX}${account.id}`)
        await redis.del(`${REDIS_SESSION_ID_PREFIX}${account.id}`)

        account = {
          ...account,
          status: "disconnected",
          telegramSession: account.telegramSession
            ? { ...account.telegramSession, status: "disconnected" }
            : account.telegramSession,
        }
      }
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

  await disconnectTelegramClient(account.id, true)

  await redis.del(`${REDIS_KEY_PREFIX}${account.id}`)
  await redis.del(`${REDIS_SESSION_ID_PREFIX}${account.id}`)

  await prisma.telegramSession.deleteMany({
    where: { channelAccountId: account.id },
  })

  await prisma.channelAccount.delete({
    where: { id: account.id },
  })

  return NextResponse.json({ success: true })
}

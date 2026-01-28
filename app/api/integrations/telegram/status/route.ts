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
      const me = await getMe(account.id)
      if (me) {
        // Real-time ma'lumotlar olindi - online
        isOnline = true
        connectedUser = {
          id: me.id?.toString(),
          username: me.username,
          firstName: me.firstName,
          lastName: me.lastName,
          phone: me.phone,
        }

        // DB'dagi ma'lumotlarni yangilash (real-time sync)
        // Telegram API hujjatlariga ko'ra - sessiya ma'lumotlari har doim yangilanishi kerak
        if (
          me.username !== account.telegramSession.connectedUsername ||
          me.firstName !== account.telegramSession.connectedFirstName
        ) {
          await prisma.telegramSession.update({
            where: { channelAccountId: account.id },
            data: {
              connectedUserId: me.id?.toString(),
              connectedUsername: me.username || null,
              connectedFirstName: me.firstName || null,
              lastSyncAt: new Date(),
            },
          })
          logger.info({ accountId: account.id }, "Telegram session synced with real-time data")
        }
      }
    } catch (error) {
      logger.error({ error, accountId: account.id }, "Error getting connected user info")
      const message = error instanceof Error ? error.message : ""
      const errorCode = (error as { code?: string })?.code || ""

      // Telegram API hujjatlariga ko'ra:
      // 1. Timeout/Connection xatosi = vaqtinchalik muammo, sessiyani o'chirmaslik
      // 2. Faqat AUTH xatolari = sessiya yaroqsiz, o'chirish kerak

      // Auth xatolari - sessiya server tomonidan bekor qilingan
      const isAuthError =
        message.includes("AUTH_KEY_UNREGISTERED") ||
        message.includes("SESSION_REVOKED") ||
        message.includes("USER_DEACTIVATED") ||
        message.includes("PHONE_NUMBER_INVALID")

      if (isAuthError) {
        // Sessiya yaroqsiz - to'liq tozalash
        logger.warn({ accountId: account.id, error: message }, "Telegram session invalidated by server")

        await prisma.channelAccount.update({
          where: { id: account.id },
          data: { status: "disconnected" },
        })

        if (account.telegramSession) {
          await prisma.telegramSession.update({
            where: { channelAccountId: account.id },
            data: {
              status: "disconnected",
              connectedUserId: null,
              connectedUsername: null,
              connectedFirstName: null,
            },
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
      } else {
        // Timeout/Connection xatosi - vaqtinchalik muammo
        // Telegram API: sessiyani saqlab qolish, DB'dagi mavjud ma'lumotlarni ko'rsatish
        logger.warn(
          { accountId: account.id, errorCode, message },
          "Temporary connection issue - keeping session, showing cached data"
        )

        // isOnline = false (real-time ulanish yo'q)
        // Lekin DB'dagi mavjud ma'lumotlarni fallback sifatida ishlatish
        if (account.telegramSession) {
          connectedUser = {
            id: account.telegramSession.connectedUserId || undefined,
            username: account.telegramSession.connectedUsername || undefined,
            firstName: account.telegramSession.connectedFirstName || undefined,
            lastName: undefined,
            phone: account.telegramSession.phone,
          }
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

import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { redis } from "@/lib/server/redis"
import { requireRole } from "@/lib/server/tenant"
import { getMe, disconnectTelegramClient } from "@/lib/server/telegram-client"
import { logger } from "@/lib/server/logger"
import { userInfoCache } from "@/lib/server/multi-level-cache"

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
  let connectionError: string | null = null

  if ((account.status === "connected" || account.status === "active") && account.telegramSession) {
    try {
      // Telegram API hujjatlariga ko'ra: real-time ma'lumotlar uchun cache'ni bypass qilish
      await userInfoCache.delete(account.id)

      logger.info({ accountId: account.id }, '[getMe] Boshlandi – Redis orqali telegram-service dan javob kutilmoqda')
      const me = await getMe(account.id)
      logger.info({ accountId: account.id, hasMe: !!me }, '[getMe] Muvaffaqiyat – real-time ma\'lumotlar olindi')
      if (me) {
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
      const message = error instanceof Error ? error.message : ""
      const errorCode = (error as { code?: string })?.code || ""
      const name = error instanceof Error ? error.name : "UnknownError"

      // Debug: qaysi qismda nima sabab chiqmayotganini aniqlash uchun
      const timeoutReason =
        message.includes('redis subscriber not available') ? 'redis_subscriber_yuq' :
        message.includes('Failed to subscribe') ? 'redis_subscribe_xato' :
        message.includes('timeout') || message.includes('timed out') ? 'telegram_service_javob_bermadi_yoki_kechikdi' :
        message.includes('Redis') ? 'redis_ulanish_yoki_prefix' :
        'boshqa_xato'
      logger.error(
        {
          accountId: account.id,
          errorName: name,
          errorCode,
          message,
          timeoutReason,
          stack: error instanceof Error ? error.stack : undefined,
        },
        `[getMe] Xato – real-time kelmadi: reason=${timeoutReason}`,
      )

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
        // Sessiya yaroqsiz -> Telegram API bo'yicha bu client endi ishlamasligi kerak.
        // Eski akkaunt ma'lumotlari UI'da ko'rinmasligi uchun DB va Redis'dan to'liq o'chiramiz.
        logger.warn({ accountId: account.id, error: message }, "Telegram session invalidated by server - removing account")

        if (account.telegramSession) {
          await prisma.telegramSession.deleteMany({
            where: { channelAccountId: account.id },
          })
        }

        await prisma.channelAccount.delete({
          where: { id: account.id },
        })

        await redis.del(`${REDIS_KEY_PREFIX}${account.id}`)
        await redis.del(`${REDIS_SESSION_ID_PREFIX}${account.id}`)

        return NextResponse.json({
          account: null,
          telegramSession: null,
          connectedUser: null,
          isOnline: false,
        })
      } else {
        // Timeout/Connection yoki boshqa vaqtinchalik muammolar:
        // - Sessiyani DB/Redis'da saqlab qolamiz
        // - Lekin fallback ma'lumotlarni UI'ga bermaymiz
        // Faqat real-time `getMe` muvaffaqiyatli bo'lsa connectedUser to'ladi.
        const lowerMessage = message.toLowerCase()
        const isTimeoutLike =
          lowerMessage.includes("timeout") ||
          lowerMessage.includes("timed out") ||
          name === "TelegramTimeoutError"

        // Timeout sababini taxminiy tahlil qilish (diagnostika uchun)
        let timeoutReason = "unknown"
        if (lowerMessage.includes("redis subscriber not available")) {
          timeoutReason = "redis_subscriber_not_available"
        } else if (lowerMessage.includes("failed to subscribe")) {
          timeoutReason = "redis_subscribe_failed"
        } else if (lowerMessage.includes("telegram service url not configured")) {
          timeoutReason = "telegram_service_url_missing"
        } else if (lowerMessage.includes("failed to reach telegram service")) {
          timeoutReason = "telegram_service_unreachable"
        } else if (lowerMessage.includes("timeout waiting for response")) {
          timeoutReason = "no_response_from_telegram_service"
        } else if (errorCode === "TELEGRAM_TIMEOUT") {
          timeoutReason = "telegram_api_operation_timeout"
        }

        const logContext = {
          accountId: account.id,
          errorName: name,
          errorCode,
          message,
          isTimeoutLike,
          timeoutReason,
        }

        // Log matnini ham aniqroq qilamiz:
        // - Timeout bo'lsa: timeout sababi bilan
        // - Boshqa xato bo'lsa: errorName va errorCode bilan
        if (isTimeoutLike) {
          logger.warn(
            logContext,
            `Telegram getMe() TIMEOUT/CONNECTION xatosi: reason=${timeoutReason || 'unknown'}`,
          )
        } else {
          logger.warn(
            logContext,
            `Telegram getMe() xatosi: name=${name}, code=${errorCode || 'none'}`,
          )
        }
        // Foydalanuvchiga qisqa tushuntirish
        if (message.includes("Client not found")) {
          connectionError = "Telegram xizmati topilmadi. Uzish va qayta ulanishni urinib ko'ring."
        } else if (lowerMessage.includes("timeout") || lowerMessage.includes("timed out") || name === "TelegramTimeoutError") {
          connectionError = "Ulanish vaqti tugadi yoki Telegram xizmati javob bermadi."
        } else if (lowerMessage.includes("redis")) {
          connectionError = "Ichki ulanish xatosi. Keyinroq qayta urinib ko'ring."
        } else {
          connectionError = "Real-time ulanish muvaffaqiyatsiz. Uzish va qayta ulanishni urinib ko'ring."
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
    connectionError: connectionError ?? undefined,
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

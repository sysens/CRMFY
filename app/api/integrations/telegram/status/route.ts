import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { redis } from "@/lib/server/redis"
import { findTelegramAccountForUser } from "@/lib/server/telegram-accounts"
import { activateTelegramClient, disconnectTelegramClient, getMe } from "@/lib/server/telegram-client"
import { Role } from "@/lib/shared/workspace-role"

const REDIS_KEY_PREFIX = "tg_client:"
const REDIS_SESSION_ID_PREFIX = "tg_session_id:"

interface ConnectedUserPayload {
  id: string
  username?: string
  firstName?: string
  lastName?: string
  phone?: string
}

function buildConnectedUserFromSession(session: {
  connectedUserId?: string | null
  connectedUsername?: string | null
  connectedFirstName?: string | null
  phone?: string | null
} | null | undefined): ConnectedUserPayload | null {
  if (!session) return null
  const hasIdentity = Boolean(session.connectedUserId || session.connectedUsername || session.connectedFirstName)
  if (!hasIdentity) return null
  return {
    id: session.connectedUserId || "unknown",
    username: session.connectedUsername || undefined,
    firstName: session.connectedFirstName || undefined,
    phone: session.phone || undefined,
  }
}

function isAuthErrorMessage(message: string): boolean {
  return (
    message.includes("AUTH_KEY_UNREGISTERED") ||
    message.includes("SESSION_REVOKED") ||
    message.includes("USER_DEACTIVATED") ||
    message.includes("PHONE_NUMBER_INVALID")
  )
}

function getConnectionErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : ""
  const lower = message.toLowerCase()

  if (message.includes("Client not found")) {
    return "Telegram client topilmadi. Qayta ulanishni urinib ko'ring."
  }

  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "Telegram xizmati javobi kechikdi. Qayta urinib ko'ring."
  }

  if (lower.includes("redis")) {
    return "Redis ulanishida xatolik. Tarmoq yoki konfiguratsiyani tekshiring."
  }

  if (
    message.includes("Invalid encrypted data format") ||
    message.includes("authenticate data")
  ) {
    return "TELEGRAM_ENCRYPTION_KEY CRM va telegram-service da bir xil emas."
  }

  if (message.includes("Channel or session not found")) {
    return "telegram-service DATABASE_URL asosiy CRM bazasidan farq qiladi."
  }

  return "Telegram bilan live ulanish muvaffaqiyatsiz."
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  let account = await findTelegramAccountForUser(auth.workspace.id, auth.user.id, {
    claimLegacyForUserId: auth.membership.role === Role.admin ? auth.user.id : undefined,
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

  let connectedUser: ConnectedUserPayload | null = null
  let isOnline = false
  let connectionError: string | null = null
  let telegramSessionPayload = account.telegramSession
    ? {
        phone: account.telegramSession.phone,
        status: account.telegramSession.status,
        connectedUsername: account.telegramSession.connectedUsername,
        connectedFirstName: account.telegramSession.connectedFirstName,
        lastSyncAt: account.telegramSession.lastSyncAt,
      }
    : null

  const storedConnectedUser = buildConnectedUserFromSession(account.telegramSession)
  if (storedConnectedUser) {
    connectedUser = storedConnectedUser
    if (account.status === "connected" || account.status === "active") {
      isOnline = true
    }
  }

  if ((account.status === "connected" || account.status === "active") && account.telegramSession) {
    try {
      const me = await getMe(account.id)

      if (!me) {
        throw new Error("Telegram getMe returned empty response")
      }

      connectedUser = {
        id: me.id?.toString() || "unknown",
        username: me.username,
        firstName: me.firstName,
        lastName: me.lastName,
        phone: me.phone,
      }
      isOnline = true

      await prisma.telegramSession.updateMany({
        where: { channelAccountId: account.id },
        data: {
          status: "connected",
          connectedUserId: connectedUser.id,
          connectedUsername: connectedUser.username || null,
          connectedFirstName: connectedUser.firstName || null,
          lastSyncAt: new Date(),
        },
      })
      telegramSessionPayload = {
        phone: account.telegramSession.phone,
        status: "connected",
        connectedUsername: connectedUser.username ?? null,
        connectedFirstName: connectedUser.firstName ?? null,
        lastSyncAt: new Date(),
      }

      await prisma.channelAccount.update({
        where: { id: account.id },
        data: {
          status: "active",
          externalId: connectedUser.id !== "unknown" ? connectedUser.id : undefined,
          name: connectedUser.firstName || connectedUser.username || account.name,
        },
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : ""

      if (message.includes("Client not found")) {
        try {
          await activateTelegramClient(account.id)
          const me = await getMe(account.id)
          if (!me) {
            throw new Error("Telegram getMe returned empty response after activation")
          }

          connectedUser = {
            id: me.id?.toString() || "unknown",
            username: me.username,
            firstName: me.firstName,
            lastName: me.lastName,
            phone: me.phone,
          }
          isOnline = true

          await prisma.telegramSession.updateMany({
            where: { channelAccountId: account.id },
            data: {
              status: "connected",
              connectedUserId: connectedUser.id,
              connectedUsername: connectedUser.username || null,
              connectedFirstName: connectedUser.firstName || null,
              lastSyncAt: new Date(),
            },
          })
          telegramSessionPayload = {
            phone: account.telegramSession.phone,
            status: "connected",
            connectedUsername: connectedUser.username ?? null,
            connectedFirstName: connectedUser.firstName ?? null,
            lastSyncAt: new Date(),
          }

          await prisma.channelAccount.update({
            where: { id: account.id },
            data: {
              status: "active",
              externalId: connectedUser.id !== "unknown" ? connectedUser.id : undefined,
              name: connectedUser.firstName || connectedUser.username || account.name,
            },
          })
        } catch (activationError) {
          logger.warn(
            { accountId: account.id, err: activationError },
            "Telegram activation/getMe failed after client not found",
          )
          if (!storedConnectedUser) {
            connectionError = getConnectionErrorMessage(activationError)
          }
        }
      } else if (isAuthErrorMessage(message)) {
        logger.warn({ accountId: account.id, error: message }, "Telegram auth invalid, removing account")

        await prisma.telegramSession.deleteMany({
          where: { channelAccountId: account.id },
        })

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
        logger.warn({ accountId: account.id, err: error }, "Telegram live getMe failed")
        if (!storedConnectedUser) {
          connectionError = getConnectionErrorMessage(error)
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
    telegramSession: telegramSessionPayload,
    connectedUser,
    isOnline,
    connectionError: connectionError ?? undefined,
  })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const account = await findTelegramAccountForUser(auth.workspace.id, auth.user.id, {
    claimLegacyForUserId: auth.membership.role === Role.admin ? auth.user.id : undefined,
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

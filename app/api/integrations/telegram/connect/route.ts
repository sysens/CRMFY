import { Provider, Role, Prisma } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { encryptSecret, decryptSecret } from "@/lib/server/crypto"
import { redis } from "@/lib/server/redis"
import { logger } from "@/lib/server/logger"

// Import from new modular structure
import {
  createTelegramClient,
  sendPhoneCode,
  signInWithCode,
  signInWith2FA,
  getSessionString,
  getMe,
  activateTelegramClient,
  type TelegramClientStub,
  type TelegramUserInfo,
} from "@/lib/server/telegram"

// Temporary local helpers since the exports from lib/server/redis are failing to be detected
async function setRedisValue(key: string, value: string | Record<string, unknown>, ttlSeconds?: number) {
  const stringValue = typeof value === 'string' ? value : JSON.stringify(value);
  if (ttlSeconds) {
    await redis.set(key, stringValue, { ex: ttlSeconds });
  } else {
    await redis.set(key, stringValue);
  }
}

async function getRedisValue<T>(key: string): Promise<T | null> {
  const value = await redis.get(key);
  if (!value) return null;
  try {
    return JSON.parse(value as string) as T;
  } catch {
    return value as unknown as T;
  }
}

async function deleteRedisValue(key: string) {
  await redis.del(key);
}

const sendCodeSchema = z.object({
  step: z.literal("send_code"),
  phone: z.string().min(5),
  name: z.string().trim().min(1).max(100).optional(),
})

const verifyCodeSchema = z.object({
  step: z.literal("verify_code"),
  channelAccountId: z.string(),
  code: z.string().min(4).max(10),
})

const verify2FASchema = z.object({
  step: z.literal("verify_2fa"),
  channelAccountId: z.string(),
  password: z.string().min(1),
})

const connectSchema = z.union([sendCodeSchema, verifyCodeSchema, verify2FASchema])

const REDIS_KEY_PREFIX = "tg_client:"
const REDIS_SESSION_ID_PREFIX = "tg_session_id:"

const extractWaitSeconds = (message?: string) => {
  if (!message) return null
  const waitMatch = message.match(/wait of (\d+) seconds/i) || message.match(/FLOOD_WAIT_?(\d+)/i)
  return waitMatch ? Number.parseInt(waitMatch[1], 10) : null
}

const resetTelegramAuthState = async (channelAccountId: string) => {
  await deleteRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`)
  await deleteRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

  await prisma.channelAccount.update({
    where: { id: channelAccountId },
      data: {
        status: "disconnected",
        accessTokenEncrypted: "",
        externalId: null,
        credentials: Prisma.JsonNull,
      },

  })

  await prisma.telegramSession.updateMany({
    where: { channelAccountId },
    data: {
      status: "disconnected",
      sessionString: encryptSecret(""),
      phoneCodeHash: null,
      twoFactorPassword: null,
      connectedUserId: null,
      connectedUsername: null,
      connectedFirstName: null,
    },
  })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  const body = await req.json().catch(() => null)
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id

  if (parsed.data.step === "send_code") {
    const { phone, name } = parsed.data

    const apiId = process.env.TELEGRAM_API_ID
    const apiHash = process.env.TELEGRAM_API_HASH

    if (!apiId || !apiHash) {
      return NextResponse.json(
        { error: "Telegram API credentials not configured. Please set TELEGRAM_API_ID and TELEGRAM_API_HASH in .env" },
        { status: 500 }
      )
    }

    try {
      const client = await createTelegramClient({
        apiId: parseInt(apiId),
        apiHash,
        phone,
      })

      const { phoneCodeHash } = await sendPhoneCode(client, phone)
      const sessionString = getSessionString(client)

      const existing = await prisma.channelAccount.findFirst({
        where: { workspaceId, provider: Provider.telegram },
      })

      const account = existing
        ? await prisma.channelAccount.update({
          where: { id: existing.id },
          data: { name: name ?? "Telegram Account", status: "pending_code" },
        })
        : await prisma.channelAccount.create({
          data: {
            workspaceId,
            provider: Provider.telegram,
            name: name ?? "Telegram Account",
            accessTokenEncrypted: "",
            status: "pending_code",
          },
        })

      await prisma.telegramSession.upsert({
        where: { channelAccountId: account.id },
        update: {
          phone,
          apiId: encryptSecret(apiId),
          apiHash: encryptSecret(apiHash),
          phoneCodeHash,
          sessionString: encryptSecret(sessionString),
          status: "pending_code",
        },
        create: {
          workspaceId,
          channelAccountId: account.id,
          phone,
          apiId: encryptSecret(apiId),
          apiHash: encryptSecret(apiHash),
          phoneCodeHash,
          sessionString: encryptSecret(sessionString),
          status: "pending_code",
        },
      })

        // We store sessionString in Redis for consistency, though bridge handles sessions internally in service
        await setRedisValue(`${REDIS_KEY_PREFIX}${account.id}`, sessionString, 600) // 10 minutes
        // Store sessionId for subsequent steps (verify_code, verify_2fa)
        await setRedisValue(`${REDIS_SESSION_ID_PREFIX}${account.id}`, client.sessionId, 600)

        return NextResponse.json({
        success: true,
        step: "code_sent",
        channelAccountId: account.id,
        message: "SMS kod yuborildi",
      })
      } catch (error) {
            logger.error({ error, phone }, "Telegram send code error")
            const rawMessage = error instanceof Error ? error.message : "Kod yuborishda xatolik"
            const waitSeconds = extractWaitSeconds(rawMessage)
            
            // Check for timeout error - likely telegram-service not running
            const isTimeoutError = rawMessage.includes('TELEGRAM_TIMEOUT') || 
                                   rawMessage.includes('Timeout') ||
                                   (error as { code?: string })?.code === 'TELEGRAM_TIMEOUT'
            
            let message: string
            if (isTimeoutError) {
              message = "Telegram servisi javob bermadi. Iltimos, keyinroq qayta urinib ko'ring yoki administrator bilan bog'laning."
              logger.error({ phone }, "Telegram service timeout - service may not be running")
            } else if (waitSeconds) {
              message = `Telegram limit. ${waitSeconds} soniya kuting.`
            } else {
              message = rawMessage
            }
            
            return NextResponse.json(
              { error: message, waitSeconds },
              { status: isTimeoutError ? 503 : 400 }
            )
          }
    }

    if (parsed.data.step === "verify_code") {
    const { channelAccountId, code } = parsed.data

    const telegramSession = await prisma.telegramSession.findUnique({
      where: { channelAccountId },
    })

    if (!telegramSession) {
      return NextResponse.json({ error: "Session topilmadi" }, { status: 404 })
    }

    if (telegramSession.status !== "pending_code" || !telegramSession.phoneCodeHash) {
      await resetTelegramAuthState(channelAccountId)
      return NextResponse.json(
        {
          error: "Sessiya eskirgan. Iltimos, kodni qaytadan yuboring.",
          reset: true,
        },
        { status: 400 }
      )
    }

        let client: TelegramClientStub | undefined

      let storedSessionId: string | null = null
      try {
        let sessionString = await getRedisValue<string>(`${REDIS_KEY_PREFIX}${channelAccountId}`)
        if (!sessionString) {
          sessionString = decryptSecret(telegramSession.sessionString)
        }

        // Get stored sessionId from send_code step
        storedSessionId = await getRedisValue<string>(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

        const apiIdStr = decryptSecret(telegramSession.apiId)
        const apiHash = decryptSecret(telegramSession.apiHash)

        // Use stored sessionId instead of creating new client
        if (storedSessionId) {
          client = { 
            sessionId: storedSessionId, 
            phone: telegramSession.phone,
            sessionString 
          }
        } else {
          // Fallback: create new client if sessionId not found (shouldn't happen normally)
          client = await createTelegramClient({
            apiId: parseInt(apiIdStr),
            apiHash: apiHash,
            phone: telegramSession.phone,
          })
        }


        let user = await signInWithCode(
        client,
        telegramSession.phone,
        telegramSession.phoneCodeHash!,
        code
      )

      const finalSessionString = getSessionString(client)

      await prisma.telegramSession.update({
        where: { channelAccountId },
        data: {
          sessionString: encryptSecret(finalSessionString),
          status: "connected",
          connectedUserId: user.id?.toString(),
          connectedUsername: user.username,
          connectedFirstName: user.firstName,
        },
      })

      await prisma.channelAccount.update({
        where: { id: channelAccountId },
        data: {
          status: "active",
          name: user.firstName || user.username || "Telegram Account",
          externalId: user.id?.toString(),
          accessTokenEncrypted: encryptSecret(finalSessionString),
          credentials: {
            id: user.id?.toString(),
            phone: telegramSession.phone,
            username: user.username,
            firstName: user.firstName,
            lastName: user.lastName,
          },
        },
      })

        await deleteRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`)
        await deleteRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

        // Activate client in telegram-service
        try {
          const activatedUser = await activateTelegramClient(channelAccountId)
          if (activatedUser) {
            user = {
              id: activatedUser.id,
              username: activatedUser.username,
              firstName: activatedUser.firstName,
              lastName: activatedUser.lastName,
            }
          }
        } catch (activateError) {
          logger.error({ error: activateError, channelAccountId }, "Failed to activate telegram client")
          // Continue anyway, client will be activated on next service restart
        }

        return NextResponse.json({
          success: true,
          step: "connected",
          user: {
            id: user.id?.toString(),
            username: user.username,
            firstName: user.firstName,
            lastName: user.lastName,
          },
        })
        } catch (error) {
          interface TelegramError {
            message?: string
            errorMessage?: string
            details?: {
              sessionString?: string
              need2FA?: boolean
            }
          }
          const errorObj = error as TelegramError
          const currentSessionString = errorObj?.details?.sessionString || (client ? getSessionString(client) : "")
          if (errorObj?.message?.includes("SESSION_PASSWORD_NEEDED") || errorObj?.errorMessage === "SESSION_PASSWORD_NEEDED") {
            await prisma.telegramSession.update({
              where: { channelAccountId },
              data: {
                sessionString: encryptSecret(currentSessionString),
                status: "pending_2fa",
              },
            })

            await prisma.channelAccount.update({
              where: { id: channelAccountId },
              data: { status: "pending_2fa" },
            })

          await setRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`, currentSessionString, 600)
          if (storedSessionId) {
            await setRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`, storedSessionId, 600)
          }

          return NextResponse.json({
              success: true,
              step: "need_2fa",
              channelAccountId,
              message: "Ikki bosqichli parol kerak",
            })
          }

        console.error("Telegram verify code error:", error)

        let errorMessage = errorObj?.message || "Kodni tekshirishda xatolik"
        if (errorObj?.message?.includes("PHONE_CODE_EXPIRED")) {
          errorMessage = "SMS kodi muddati tugagan. Iltimos, kodni qaytadan so'rang."
        } else if (errorObj?.message?.includes("PHONE_CODE_INVALID")) {
          errorMessage = "Noto'g'ri kod kiritildi. Iltimos, tekshirib qaytadan kiriting."
        }

        if (errorMessage.includes("AUTH_KEY_UNREGISTERED")) {
          await resetTelegramAuthState(channelAccountId)
          return NextResponse.json(
            {
              error: "Telegram ulanishi uzildi yoki sessiya yaroqsiz bo'ldi. Iltimos, kodni qaytadan yuboring va yana urinib ko'ring.",
              reset: true,
            },
            { status: 400 }
          )
        }

        const waitSeconds = extractWaitSeconds(errorMessage)
        const responseMessage = waitSeconds
          ? `Telegram limit. ${waitSeconds} soniya kuting.`
          : errorMessage

        return NextResponse.json(
          { error: responseMessage, waitSeconds },
          { status: 400 }
        )

        }
    }

    if (parsed.data.step === "verify_2fa") {
    const { channelAccountId, password } = parsed.data

    const telegramSession = await prisma.telegramSession.findUnique({
      where: { channelAccountId },
    })

    if (!telegramSession) {
      return NextResponse.json({ error: "Session topilmadi" }, { status: 404 })
    }

    if (telegramSession.status !== "pending_2fa") {
      await resetTelegramAuthState(channelAccountId)
      return NextResponse.json(
        {
          error: "Sessiya eskirgan. Iltimos, kodni qaytadan yuboring.",
          reset: true,
        },
        { status: 400 }
      )
    }

        try {
          let sessionString = await getRedisValue<string>(`${REDIS_KEY_PREFIX}${channelAccountId}`)
          logger.debug({ channelAccountId, hasSession: !!sessionString }, "Retrieved session from Redis")
          
          if (!sessionString) {
            sessionString = decryptSecret(telegramSession.sessionString)
            logger.debug({ channelAccountId }, "Decrypted session from database")
          }

          if (!sessionString || sessionString.trim().length === 0) {
            logger.warn({ channelAccountId }, "Invalid session string")
            await resetTelegramAuthState(channelAccountId)
            return NextResponse.json(
              { error: "Sessiya yaroqsiz. Iltimos, kodni qaytadan yuboring.", reset: true },
              { status: 400 }
            )
          }


        // Get stored sessionId from send_code step
        const storedSessionId = await getRedisValue<string>(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

        let client: TelegramClientStub
        // Use stored sessionId instead of creating new client
        if (storedSessionId) {
          client = { 
            sessionId: storedSessionId, 
            phone: telegramSession.phone,
            sessionString 
          }
        } else {
          const fallbackSessionId = `auth-${telegramSession.phone}-${Date.now()}`
          await setRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`, fallbackSessionId, 600)
          client = {
            sessionId: fallbackSessionId,
            phone: telegramSession.phone,
            sessionString,
          }
        }

          let user = await signInWith2FA(client, password)

      const finalSessionString = getSessionString(client)

      await prisma.telegramSession.update({
        where: { channelAccountId },
        data: {
          sessionString: encryptSecret(finalSessionString),
          status: "connected",
          connectedUserId: user.id?.toString(),
          connectedUsername: user.username,
          connectedFirstName: user.firstName,
        },
      })

      await prisma.channelAccount.update({
        where: { id: channelAccountId },
        data: {
          status: "active",
          name: user.firstName || user.username || "Telegram Account",
          externalId: user.id?.toString(),
          accessTokenEncrypted: encryptSecret(finalSessionString),
          credentials: {
            id: user.id?.toString(),
            phone: telegramSession.phone,
            username: user.username,
            firstName: user.firstName,
            lastName: user.lastName,
          },
        },
      })

      await deleteRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`)
      await deleteRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

      // Activate client in telegram-service
      try {
        const activatedUser = await activateTelegramClient(channelAccountId)
        if (activatedUser) {
          user = {
            id: activatedUser.id,
            username: activatedUser.username,
            firstName: activatedUser.firstName,
            lastName: activatedUser.lastName,
          }
        }
      } catch (activateError) {
        logger.error({ error: activateError, channelAccountId }, "Failed to activate telegram client")
        // Continue anyway, client will be activated on next service restart
      }

      return NextResponse.json({
        success: true,
        step: "connected",
        user: {
          id: user.id?.toString(),
          username: user.username,
          firstName: user.firstName,
          lastName: user.lastName,
        },
      })
      } catch (error) {
        logger.error({ error, channelAccountId }, "Telegram 2FA error")
        interface TelegramError {
          message?: string
        }
        const errorObj = error as TelegramError
        let errorMessage = errorObj?.message || "2FA parolida xatolik"
        if (errorObj?.message?.includes("PASSWORD_HASH_INVALID")) {
          errorMessage = "Noto'g'ri 2FA paroli kiritildi."
        } else if (errorObj?.message?.includes("AUTH_KEY_UNREGISTERED")) {
          errorMessage = "Telegram ulanishi uzildi yoki sessiya yaroqsiz bo'ldi. Iltimos, kodni qaytadan yuboring va yana urinib ko'ring."
          await resetTelegramAuthState(channelAccountId)
          return NextResponse.json(
            { error: errorMessage, reset: true },
            { status: 400 }
          )
        }
          const waitSeconds = extractWaitSeconds(errorMessage)
          const responseMessage = waitSeconds
            ? `Telegram limit. ${waitSeconds} soniya kuting.`
            : errorMessage

          return NextResponse.json(
            { error: responseMessage, waitSeconds },
            { status: 400 }
          )
      }
  }

  return NextResponse.json({ error: "Invalid step" }, { status: 400 })
}

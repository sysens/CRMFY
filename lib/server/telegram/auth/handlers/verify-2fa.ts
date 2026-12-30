import { prisma } from "@/lib/server/db"
import { encryptSecret } from "@/lib/server/crypto"
import { decryptTelegramSession, encryptTelegramSession } from "@/lib/server/telegram/crypto"
import { logger } from "@/lib/server/logger"
import {
  findTelegramAccountByIdForUser,
  linkTelegramAccountToUser,
  mergeTelegramChannelAccountDuplicates,
  normalizeTelegramPhone,
} from "@/lib/server/telegram-accounts"
import {
  signInWith2FA,
  getSessionString,
  activateTelegramClient,
  type TelegramClientStub,
} from "@/lib/server/telegram"
import {
  setRedisValue,
  getRedisValue,
  deleteRedisValue,
  findFinishedTelegramLogin,
  resetTelegramAuthState,
  getPendingAuthSessionId,
  isTelegramLoginLost,
  REDIS_KEY_PREFIX,
  REDIS_SESSION_ID_PREFIX,
  type TelegramError,
} from "./utils"

interface Verify2FAInput {
  workspaceId: string
  userId: string
  channelAccountId: string
  password: string
}

interface Verify2FAResult {
  success: boolean
  step?: string
  user?: {
    id?: string
    username?: string
    firstName?: string
    lastName?: string
  }
  error?: string
  waitSeconds?: number | null
  reset?: boolean
  status?: number
}

export async function handleVerify2FA(input: Verify2FAInput): Promise<Verify2FAResult> {
  const { workspaceId, userId, channelAccountId, password } = input

  const account = await findTelegramAccountByIdForUser(workspaceId, userId, channelAccountId)
  const telegramSession = account?.telegramSession

  if (!telegramSession) {
    return { success: false, error: "Telegram akkaunt topilmadi", status: 404 }
  }

  if (telegramSession.status !== "pending_2fa") {
    const connectedUser = await findFinishedTelegramLogin(channelAccountId)
    if (connectedUser) return { success: true, step: "connected", user: connectedUser }

    await resetTelegramAuthState(channelAccountId)
    return {
      success: false,
      error: "Sessiya eskirgan. Iltimos, kodni qaytadan yuboring.",
      reset: true,
      status: 400,
    }
  }

  try {
    let sessionString = await getRedisValue<string>(`${REDIS_KEY_PREFIX}${channelAccountId}`)
    logger.debug({ channelAccountId, hasSession: !!sessionString }, "Retrieved session from Redis")

    if (!sessionString) {
      sessionString = decryptTelegramSession(telegramSession.sessionString)
      logger.debug({ channelAccountId }, "Decrypted session from database")
    }

    if (!sessionString || sessionString.trim().length === 0) {
      logger.warn({ channelAccountId }, "Invalid session string")
      await resetTelegramAuthState(channelAccountId)
      return {
        success: false,
        error: "Sessiya yaroqsiz. Iltimos, kodni qaytadan yuboring.",
        reset: true,
        status: 400,
      }
    }

    let sessionId =
      (await getRedisValue<string>(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)) ||
      getPendingAuthSessionId(account?.credentials)
    if (!sessionId) {
      // The service accepts only letters, digits, "-" and "_", so not the phone with its "+".
      sessionId = `auth-${channelAccountId}-${Date.now()}`
      await setRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`, sessionId, 600)
    }
    const client: TelegramClientStub = { sessionId, phone: telegramSession.phone, sessionString }

    const user = await signInWith2FA(client, password)

    const finalSessionString = getSessionString(client)
    const phoneNormalized = normalizeTelegramPhone(telegramSession.phone)

    // First: the phone and the Telegram id are unique per workspace and may still be on the old account.
    await mergeTelegramChannelAccountDuplicates({
      workspaceId,
      keepChannelAccountId: channelAccountId,
      externalId: user.id?.toString(),
      phoneNormalized: phoneNormalized || null,
    })

    await linkTelegramAccountToUser(workspaceId, userId, channelAccountId, userId)

    // Together: a repeated request treats a "connected" session as a finished login.
    await prisma.$transaction([
      prisma.telegramSession.update({
        where: { channelAccountId },
        data: {
          sessionString: encryptTelegramSession(finalSessionString),
          phoneNormalized: phoneNormalized || null,
          status: "connected",
          connectedUserId: user.id?.toString(),
          connectedUsername: user.username,
          connectedFirstName: user.firstName,
        },
      }),
      prisma.channelAccount.update({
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
      }),
    ])

    await deleteRedisValue(`${REDIS_KEY_PREFIX}${channelAccountId}`)
    await deleteRedisValue(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)

    // 2FA muvaffaqiyatli - darhol javob qaytarish
    // activateTelegramClient background'da ishlaydi (timeout xatosi bo'lmasligi uchun)
    const currentUser = {
      id: user.id?.toString(),
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
    }

    // Background'da client'ni aktivlashtirish (await qilmasdan)
    activateTelegramClient(channelAccountId)
      .then((activatedUser) => {
        if (activatedUser) {
          logger.info({ channelAccountId, user: activatedUser }, "Telegram client activated in background")
        }
      })
      .catch((activateError) => {
        logger.warn({ err: activateError, channelAccountId }, "Background activation failed (non-blocking)")
      })

    return {
      success: true,
      step: "connected",
      user: currentUser,
    }
  } catch (error) {
    const connectedUser = await findFinishedTelegramLogin(channelAccountId)
    if (connectedUser) return { success: true, step: "connected", user: connectedUser }

    logger.error({ err: error, channelAccountId }, "Telegram 2FA error")

    const errorObj = error as TelegramError
    let errorMessage = errorObj?.message || "2FA parolida xatolik"

    if (errorObj?.message?.includes("PASSWORD_HASH_INVALID")) {
      errorMessage = "Noto'g'ri 2FA paroli kiritildi."
    } else if (isTelegramLoginLost(errorObj)) {
      errorMessage = "Telegram ulanishi uzildi yoki sessiya yaroqsiz bo'ldi. Iltimos, kodni qaytadan yuboring va yana urinib ko'ring."
      await resetTelegramAuthState(channelAccountId)
      return {
        success: false,
        error: errorMessage,
        reset: true,
        status: 400,
      }
    }

    return {
      success: false,
      error: errorMessage,
      waitSeconds: errorObj?.details?.waitSeconds ?? null,
      status: 400,
    }
  }
}

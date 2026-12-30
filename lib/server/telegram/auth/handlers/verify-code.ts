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
  signInWithCode,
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
  isTelegramLoginLost,
  REDIS_KEY_PREFIX,
  REDIS_SESSION_ID_PREFIX,
  getPendingAuthSessionId,
  type TelegramError,
} from "./utils"

interface VerifyCodeInput {
  workspaceId: string
  userId: string
  channelAccountId: string
  code: string
}

interface VerifyCodeResult {
  success: boolean
  step?: string
  channelAccountId?: string
  message?: string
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

export async function handleVerifyCode(input: VerifyCodeInput): Promise<VerifyCodeResult> {
  const { workspaceId, userId, channelAccountId, code } = input

  const account = await findTelegramAccountByIdForUser(workspaceId, userId, channelAccountId)

  const telegramSession = account?.telegramSession
  if (!telegramSession) {
    return { success: false, error: "Telegram akkaunt topilmadi", status: 404 }
  }

  if (telegramSession.status === "pending_2fa") {
    return {
      success: true,
      step: "need_2fa",
      channelAccountId,
      message: "Ikki bosqichli parol kerak",
    }
  }

  if (telegramSession.status !== "pending_code" || !telegramSession.phoneCodeHash) {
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

  let client: TelegramClientStub | undefined
  let storedSessionId: string | null = null

  try {
    let sessionString = await getRedisValue<string>(`${REDIS_KEY_PREFIX}${channelAccountId}`)
    if (!sessionString) {
      sessionString = decryptTelegramSession(telegramSession.sessionString)
    }

    storedSessionId =
      (await getRedisValue<string>(`${REDIS_SESSION_ID_PREFIX}${channelAccountId}`)) ||
      getPendingAuthSessionId(account?.credentials)

    if (!storedSessionId) {
      await resetTelegramAuthState(channelAccountId)
      return {
        success: false,
        error: "Sessiya eskirgan. Iltimos, kodni qaytadan yuboring.",
        reset: true,
        status: 400,
      }
    }

    client = {
      sessionId: storedSessionId,
      phone: telegramSession.phone,
      sessionString,
    }

    const user = await signInWithCode(client, telegramSession.phone, telegramSession.phoneCodeHash!, code)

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

    // Login muvaffaqiyatli - darhol javob qaytarish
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

    const errorObj = error as TelegramError
    const currentSessionString = errorObj?.details?.sessionString || (client ? getSessionString(client) : "")

    if (errorObj?.message?.includes("SESSION_PASSWORD_NEEDED") || errorObj?.errorMessage === "SESSION_PASSWORD_NEEDED") {
      await prisma.telegramSession.update({
        where: { channelAccountId },
        data: {
          sessionString: encryptTelegramSession(currentSessionString),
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

      return {
        success: true,
        step: "need_2fa",
        channelAccountId,
        message: "Ikki bosqichli parol kerak",
      }
    }

    logger.error({ err: error, channelAccountId }, "Telegram verify code error")

    let errorMessage = errorObj?.message || "Kodni tekshirishda xatolik"
    if (errorObj?.message?.includes("PHONE_CODE_EXPIRED")) {
      errorMessage = "SMS kodi muddati tugagan. Iltimos, kodni qaytadan so'rang."
    } else if (errorObj?.message?.includes("PHONE_CODE_INVALID")) {
      errorMessage = "Noto'g'ri kod kiritildi. Iltimos, tekshirib qaytadan kiriting."
    }

    if (isTelegramLoginLost(errorObj)) {
      await resetTelegramAuthState(channelAccountId)
      return {
        success: false,
        error: "Telegram ulanishi uzildi yoki sessiya yaroqsiz bo'ldi. Iltimos, kodni qaytadan yuboring va yana urinib ko'ring.",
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

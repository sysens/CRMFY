import { Provider } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
import { encryptSecret } from "@/lib/server/crypto"
import { encryptTelegramSession } from "@/lib/server/telegram/crypto"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import { findTelegramAccountForUser } from "@/lib/server/telegram-accounts"
import { createTelegramClient, sendPhoneCode, getSessionString } from "@/lib/server/telegram"
import {
  setRedisValue,
  REDIS_KEY_PREFIX,
  REDIS_SESSION_ID_PREFIX,
  extractWaitSeconds,
  withPendingAuthSessionId,
} from "./utils"

interface SendCodeInput {
  phone: string
  name?: string
  workspaceId: string
  userId: string
  claimLegacyAccount?: boolean
}

interface SendCodeResult {
  success: boolean
  step?: string
  channelAccountId?: string
  message?: string
  error?: string
  waitSeconds?: number | null
  status?: number
}

export async function handleSendCode(input: SendCodeInput): Promise<SendCodeResult> {
  const { phone, name, workspaceId, userId, claimLegacyAccount = false } = input

  const apiId = process.env.TELEGRAM_API_ID ?? ""
  const apiHash = process.env.TELEGRAM_API_HASH ?? ""

  try {
    if (!apiId || !apiHash) {
      throw new Error("Telegram API credentials not configured")
    }
    const client = await createTelegramClient({
      phone,
    })

    const { phoneCodeHash, isCodeViaApp } = await sendPhoneCode(client, phone)
    const sessionString = getSessionString(client)

    const existing = await findTelegramAccountForUser(workspaceId, userId, {
      claimLegacyForUserId: claimLegacyAccount ? userId : undefined,
    })

    const account = existing
      ? await prisma.channelAccount.update({
          where: { id: existing.id },
          data: {
            userId,
            name: name ?? "Telegram Account",
            status: "pending_code",
            credentials: withPendingAuthSessionId(existing.credentials, client.sessionId),
          },
        })
      : await prisma.channelAccount.create({
          data: {
            workspaceId,
            userId,
            provider: Provider.telegram,
            name: name ?? "Telegram Account",
            accessTokenEncrypted: "",
            status: "pending_code",
            credentials: withPendingAuthSessionId(null, client.sessionId),
          },
        })

    await prisma.telegramSession.upsert({
      where: { channelAccountId: account.id },
      update: {
        phone,
        apiId: encryptSecret(apiId),
        apiHash: encryptSecret(apiHash),
        phoneCodeHash,
        sessionString: encryptTelegramSession(sessionString),
        status: "pending_code",
      },
      create: {
        workspaceId,
        channelAccountId: account.id,
        phone,
        apiId: encryptSecret(apiId),
        apiHash: encryptSecret(apiHash),
        phoneCodeHash,
        sessionString: encryptTelegramSession(sessionString),
        status: "pending_code",
      },
    })

    await setRedisValue(`${REDIS_KEY_PREFIX}${account.id}`, sessionString, 600)
    await setRedisValue(`${REDIS_SESSION_ID_PREFIX}${account.id}`, client.sessionId, 600)

    await broadcastRealtime(workspaceId, {
      type: "telegram.auth_code_sent",
      payload: {
        channelAccountId: account.id,
        userId,
        phone,
        isCodeViaApp,
      },
    })

    return {
      success: true,
      step: "code_sent",
      channelAccountId: account.id,
      message: isCodeViaApp
        ? "Kod Telegram ilovasidagi mavjud sessiyaga yuborildi. Telefoningizdagi Telegram chatlarini tekshiring."
        : "Tasdiqlash kodi yuborildi.",
    }
  } catch (error) {
    logger.error({ error, phone }, "Telegram send code error")
    const rawMessage = error instanceof Error ? error.message : "Kod yuborishda xatolik"
    const waitSeconds = extractWaitSeconds(rawMessage)

    const isTimeoutError =
      rawMessage.includes("TELEGRAM_TIMEOUT") ||
      rawMessage.includes("Timeout") ||
      (error as { code?: string })?.code === "TELEGRAM_TIMEOUT"

    let message: string
    if (isTimeoutError) {
      message = "Telegram servisi javob bermadi. Iltimos, keyinroq qayta urinib ko'ring yoki administrator bilan bog'laning."
      logger.error({ phone }, "Telegram service timeout - service may not be running")
    } else if (waitSeconds) {
      message = `Telegram limit. ${waitSeconds} soniya kuting.`
    } else {
      message = rawMessage
    }

    return {
      success: false,
      error: message,
      waitSeconds,
      status: isTimeoutError ? 503 : 400,
    }
  }
}

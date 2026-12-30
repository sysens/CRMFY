import { Provider } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
import { encryptSecret } from "@/lib/server/crypto"
import { encryptTelegramSession } from "@/lib/server/telegram/crypto"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import {
  findTelegramAccountForUser,
  findWorkspaceTelegramAccountByPhone,
  linkTelegramAccountToUser,
  normalizeTelegramPhone,
} from "@/lib/server/telegram-accounts"
import { createTelegramClient, sendPhoneCode, getSessionString } from "@/lib/server/telegram"
import { TELEGRAM_SERVICE_DOWN } from "@/lib/server/telegram/auth/client-creator"
import {
  setRedisValue,
  REDIS_KEY_PREFIX,
  REDIS_SESSION_ID_PREFIX,
  isPendingTelegramLoginStale,
  withPendingAuthSessionId,
  type TelegramError,
} from "./utils"

interface SendCodeInput {
  phone: string
  name?: string
  workspaceId: string
  userId: string
  /** Settings editors may take a colleague's account of this phone without its login code; others may not. */
  canUseColleagueAccount?: boolean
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
  const {
    phone,
    name,
    workspaceId,
    userId,
    canUseColleagueAccount = false,
  } = input

  const apiId = process.env.TELEGRAM_API_ID ?? ""
  const apiHash = process.env.TELEGRAM_API_HASH ?? ""
  const normalizedPhone = normalizeTelegramPhone(phone)

  try {
    if (!apiId || !apiHash) {
      throw new Error("Serverda TELEGRAM_API_ID va TELEGRAM_API_HASH sozlanmagan")
    }
    const existing = await findTelegramAccountForUser(workspaceId, userId)
    const isExistingPhone = normalizeTelegramPhone(existing?.telegramSession?.phone ?? "") === normalizedPhone

    // A new code would put the live account back to "pending" and cut it off from the inbox.
    if (
      existing?.telegramSession?.status === "connected" &&
      (existing.status === "active" || existing.status === "connected")
    ) {
      return isExistingPhone
        ? {
            success: true,
            step: "connected",
            channelAccountId: existing.id,
            message: "Bu Telegram akkaunti allaqachon ulangan.",
          }
        : {
            success: false,
            error: "Sizda ulangan Telegram akkaunti bor. Boshqa raqamni ulash uchun avval uni uzing.",
            status: 409,
          }
    }

    const workspaceAccount = normalizedPhone
      ? await findWorkspaceTelegramAccountByPhone(workspaceId, normalizedPhone)
      : null
    const ownsWorkspaceAccount = Boolean(
      workspaceAccount &&
        (workspaceAccount.userId === userId || workspaceAccount.members.some((member) => member.userId === userId))
    )
    const canUseWorkspaceAccount = ownsWorkspaceAccount || canUseColleagueAccount

    if (workspaceAccount && workspaceAccount.id !== existing?.id) {
      if (workspaceAccount.status === "active" || workspaceAccount.status === "connected") {
        if (!canUseWorkspaceAccount) {
          return {
            success: false,
            error: "Bu raqam boshqa xodimga ulangan. Unga qo'shilish uchun administratorga murojaat qiling.",
            status: 409,
          }
        }

        await linkTelegramAccountToUser(workspaceId, userId, workspaceAccount.id, userId)

        return {
          success: true,
          step: "connected",
          channelAccountId: workspaceAccount.id,
          message: "Mavjud Telegram akkaunti profilingizga ulandi.",
        }
      }

      if (
        !ownsWorkspaceAccount &&
        (workspaceAccount.status === "pending_code" || workspaceAccount.status === "pending_2fa") &&
        !isPendingTelegramLoginStale(workspaceAccount.telegramSession?.updatedAt)
      ) {
        return {
          success: false,
          error: "Bu Telegram akkaunti ayni paytda ulanish jarayonida. Avval mavjud ulanishni yakunlang.",
          status: 409,
        }
      }
    }

    const hasChats = async (channelAccountId: string) =>
      (await prisma.conversation.count({ where: { workspaceId, channelAccountId } })) > 0

    // One row per phone: message ids repeat between Telegram accounts, so a second phone on a row
    // with chats would mix them and drop new messages as duplicates. A disconnected row that is not
    // the user's is merged in only after the code is verified. Without chats it is a login nobody
    // finished: reusing it would let its owner read the chats of the user who does finish.
    const canReuseWorkspaceAccount = Boolean(
      workspaceAccount &&
        (ownsWorkspaceAccount || (canUseColleagueAccount && (await hasChats(workspaceAccount.id))))
    )
    let accountToReuse = canReuseWorkspaceAccount ? workspaceAccount : null
    if (!accountToReuse && existing) {
      const isSamePhone = isExistingPhone && !workspaceAccount
      if (isSamePhone || !(await hasChats(existing.id))) accountToReuse = existing
    }
    // Unique per workspace: verification sets it once the other row is merged.
    const phoneNormalized = workspaceAccount && !canReuseWorkspaceAccount ? null : normalizedPhone || null

    const client = await createTelegramClient({
      phone,
    })

    const { phoneCodeHash, isCodeViaApp } = await sendPhoneCode(client, phone)
    const sessionString = getSessionString(client)

    const account = accountToReuse
      ? await prisma.channelAccount.update({
          where: { id: accountToReuse.id },
          data: {
            name: name ?? "Telegram Account",
            status: "pending_code",
            credentials: withPendingAuthSessionId(accountToReuse.credentials, client.sessionId),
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

    await linkTelegramAccountToUser(workspaceId, userId, account.id, userId)

    await prisma.telegramSession.upsert({
      where: { channelAccountId: account.id },
      update: {
        phone,
        phoneNormalized,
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
        phoneNormalized,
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
    logger.error({ err: error }, "Telegram send code error")
    const rawMessage = error instanceof Error ? error.message : "Kod yuborishda xatolik"
    const waitSeconds = (error as TelegramError)?.details?.waitSeconds ?? null

    const errorCode = (error as { code?: string })?.code
    const isServiceDown =
      rawMessage.includes("TELEGRAM_TIMEOUT") ||
      rawMessage.includes("Timeout") ||
      errorCode === "TELEGRAM_TIMEOUT" ||
      errorCode === "TELEGRAM_CONNECTION_ERROR"

    let message: string
    if (isServiceDown) {
      message = TELEGRAM_SERVICE_DOWN
      logger.error("Telegram service timeout - service may not be running")
    } else {
      message = rawMessage
    }

    return {
      success: false,
      error: message,
      waitSeconds,
      status: isServiceDown ? 503 : 400,
    }
  }
}

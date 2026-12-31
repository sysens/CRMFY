import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { logger } from "@/lib/server/logger"
import { getTelegramServiceUrl, TELEGRAM_SERVICE_DOWN } from "@/lib/server/telegram/auth/client-creator"
import { findConversationForZernioAction } from "@/lib/server/zernio-inbox-route-access"
import { Provider } from "@/lib/shared/prisma-enums"

/** Suhbat Telegram'ning shaxsiy akkauntida bo'lishi shart: bot stiker to'plami va qo'ng'iroqqa ega emas. */
export async function findTelegramConversation(auth: AuthenticatedContext, conversationId: string) {
  const conversation = await findConversationForZernioAction(auth, conversationId, "inbox:create_all")
  const { provider, credentials } = conversation.channelAccount
  if (provider !== Provider.telegram || (credentials as { accountType?: string } | null)?.accountType === "bot") {
    throw new Error("Bu imkoniyat faqat Telegram akkaunti orqali yozishilgan suhbatlarda ishlaydi.")
  }
  return conversation
}

/** telegram-service'ga so'rov; uning o'qiladigan rad javobi xato matni bo'lib qaytadi. */
export async function requestTelegramService(
  path: string,
  params: Record<string, string | undefined>,
  init: RequestInit = {}
): Promise<Response> {
  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))
  )
  let response: Response
  try {
    response = await fetch(`${getTelegramServiceUrl()}${path}?${query}`, {
      cache: "no-store",
      ...init,
      headers: { ...init.headers, "X-Telegram-Service-Key": process.env.TELEGRAM_SERVICE_API_KEY ?? "" },
    })
  } catch (error) {
    logger.warn({ err: error, path }, "telegram-service gave no usable answer")
    throw new Error(TELEGRAM_SERVICE_DOWN)
  }
  if (!response.ok) {
    const answer = (await response.json().catch(() => null)) as { error?: string } | null
    logger.warn({ path, status: response.status }, "telegram-service refused a request")
    throw new Error((response.status !== 401 && answer?.error) || TELEGRAM_SERVICE_DOWN)
  }
  return response
}

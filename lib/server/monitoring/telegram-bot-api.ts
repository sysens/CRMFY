import type { TelegramMonitoringBotConfig } from "./telegram-bot-config"

interface TelegramApiResponse<T> {
  ok: boolean
  result: T
  description?: string
}

interface TelegramChat {
  id: number
}

interface TelegramMessage {
  message_id: number
  chat: TelegramChat
  text?: string
}

interface TelegramCallbackQuery {
  id: string
  data?: string
  message?: TelegramMessage
}

interface TelegramUpdate {
  update_id: number
  message?: TelegramMessage
  callback_query?: TelegramCallbackQuery
}

interface TelegramInlineKeyboardButton {
  text: string
  callback_data: string
}

interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][]
}

const TELEGRAM_API_BASE = "https://api.telegram.org"
const TELEGRAM_MAX_TEXT_LENGTH = 4096
const TRUNCATED_SUFFIX = "\n\n...[davomi kesildi]"

function truncateTelegramText(text: string): string {
  if (text.length <= TELEGRAM_MAX_TEXT_LENGTH) {
    return text
  }

  return `${text.slice(0, TELEGRAM_MAX_TEXT_LENGTH - TRUNCATED_SUFFIX.length)}${TRUNCATED_SUFFIX}`
}

async function callTelegramApi<T>(
  config: TelegramMonitoringBotConfig,
  method: string,
  body: Record<string, string | number | boolean | string[] | TelegramInlineKeyboardMarkup | undefined>
): Promise<T> {
  const controller = new AbortController()
  const pollTimeoutSeconds = typeof body.timeout === "number" ? body.timeout : 0
  const requestTimeoutMs = Math.max(60_000, (pollTimeoutSeconds + 15) * 1000)
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)

  try {
    const response = await fetch(`${TELEGRAM_API_BASE}/bot${config.botToken}/${method}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    const payload = (await response.json()) as TelegramApiResponse<T>
    if (!response.ok || !payload.ok) {
      throw new Error(payload.description || `Telegram API error: ${method}`)
    }

    return payload.result
  } finally {
    clearTimeout(timeout)
  }
}

export async function getTelegramBotUpdates(
  config: TelegramMonitoringBotConfig,
  offset: number | null
): Promise<TelegramUpdate[]> {
  return callTelegramApi<TelegramUpdate[]>(config, "getUpdates", {
    timeout: config.pollTimeoutSeconds,
    allowed_updates: ["message", "callback_query"],
    offset: offset ?? undefined,
  })
}

export async function sendTelegramBotMessage(
  config: TelegramMonitoringBotConfig,
  chatId: string,
  text: string,
  replyMarkup?: TelegramInlineKeyboardMarkup
): Promise<TelegramMessage> {
  return callTelegramApi<TelegramMessage>(config, "sendMessage", {
    chat_id: chatId,
    text: truncateTelegramText(text),
    disable_web_page_preview: true,
    reply_markup: replyMarkup,
  })
}

export async function editTelegramBotMessage(
  config: TelegramMonitoringBotConfig,
  chatId: string,
  messageId: number,
  text: string,
  replyMarkup?: TelegramInlineKeyboardMarkup
): Promise<void> {
  try {
    await callTelegramApi<TelegramMessage>(config, "editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: truncateTelegramText(text),
      disable_web_page_preview: true,
      reply_markup: replyMarkup,
    })
  } catch (error) {
    // The same button pressed twice: the message already shows this text.
    if (error instanceof Error && error.message.includes("message is not modified")) return
    throw error
  }
}

export async function answerTelegramCallbackQuery(
  config: TelegramMonitoringBotConfig,
  callbackQueryId: string,
  text?: string
): Promise<boolean> {
  return callTelegramApi<boolean>(config, "answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text,
  })
}

export type {
  TelegramInlineKeyboardButton,
  TelegramInlineKeyboardMarkup,
  TelegramUpdate,
}

import { logger } from "@/lib/server/logger"
import {
  answerTelegramCallbackQuery,
  editTelegramBotMessage,
  getTelegramBotUpdates,
  sendTelegramBotMessage,
  type TelegramInlineKeyboardMarkup,
  type TelegramUpdate,
} from "@/lib/server/monitoring/telegram-bot-api"
import {
  formatPresenceStatus,
  formatProviderStatus,
  getMonitoringProviderButtons,
  getProviderWorkspaceOverviews,
  getWorkspaceProviderAccounts,
  type MonitoredProvider,
  providerCode,
  providerFromCode,
  providerLabel,
} from "@/lib/server/monitoring/integration-status.service"
import {
  isTelegramMonitoringChatAuthorized,
  readTelegramMonitoringBotConfig,
  type TelegramMonitoringBotConfig,
} from "@/lib/server/monitoring/telegram-bot-config"
import { resolveRuntimeLogContext } from "@/lib/server/monitoring/runtime-context"

const CALLBACK_PREFIX = "mb"
const HOME_CALLBACK = `${CALLBACK_PREFIX}|home`
const PROVIDER_CALLBACK_PREFIX = `${CALLBACK_PREFIX}|p|`
const WORKSPACE_CALLBACK_PREFIX = `${CALLBACK_PREFIX}|w|`

let pollingStarted = false
let pollingStopped = false
let nextUpdateOffset: number | null = null

function buildHomeKeyboard(): TelegramInlineKeyboardMarkup {
  const buttons = getMonitoringProviderButtons()
  const rows: TelegramInlineKeyboardMarkup["inline_keyboard"] = []

  for (let index = 0; index < buttons.length; index += 2) {
    rows.push(
      buttons.slice(index, index + 2).map((button) => ({
        text: button.label,
        callback_data: `${PROVIDER_CALLBACK_PREFIX}${button.code}`,
      }))
    )
  }

  return { inline_keyboard: rows }
}

function buildProviderKeyboard(provider: MonitoredProvider, workspaceIds: readonly { workspaceId: string; workspaceName: string }[]): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardMarkup["inline_keyboard"] = workspaceIds.map((workspace) => [
    {
      text: workspace.workspaceName,
      callback_data: `${WORKSPACE_CALLBACK_PREFIX}${providerCode(provider)}|${workspace.workspaceId}`,
    },
  ])

  rows.push([{ text: "Bosh menyu", callback_data: HOME_CALLBACK }])
  return { inline_keyboard: rows }
}

function buildWorkspaceKeyboard(provider: MonitoredProvider): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [{ text: `${providerLabel(provider)} ro'yxati`, callback_data: `${PROVIDER_CALLBACK_PREFIX}${providerCode(provider)}` }],
      [{ text: "Bosh menyu", callback_data: HOME_CALLBACK }],
    ],
  }
}

function buildHomeText(): string {
  const runtimeContext = resolveRuntimeLogContext()
  return [
    "CRMFY monitoring boti.",
    `Servis: ${runtimeContext.serviceName}`,
    `Manba: ${runtimeContext.runtimeOrigin} (${runtimeContext.hostHint})`,
    "",
    "Quyidagi tugmalardan birini bosing:",
    "- Telegram",
    "- WhatsApp",
    "- TikTok",
    "- Facebook",
    "- Instagram",
  ].join("\n")
}

async function buildProviderOverview(provider: MonitoredProvider): Promise<{
  text: string
  replyMarkup: TelegramInlineKeyboardMarkup
}> {
  const workspaces = await getProviderWorkspaceOverviews(provider)
  const lines = [
    `${providerLabel(provider)} bo'yicha workspace holati`,
    "",
  ]

  if (workspaces.length === 0) {
    lines.push("Hozircha hech qanday akkaunt topilmadi.")
  } else {
    for (const workspace of workspaces) {
      lines.push(
        `- ${workspace.workspaceName}: jami ${workspace.totalAccounts}, ulangan ${workspace.connectedAccounts}, uzilgan ${workspace.disconnectedAccounts}`
      )
    }
  }

  return {
    text: lines.join("\n"),
    replyMarkup: buildProviderKeyboard(provider, workspaces),
  }
}

async function buildWorkspaceDetail(provider: MonitoredProvider, workspaceId: string): Promise<{
  text: string
  replyMarkup: TelegramInlineKeyboardMarkup
}> {
  const accounts = await getWorkspaceProviderAccounts(provider, workspaceId)
  const workspaceName = accounts[0]?.workspaceName ?? workspaceId
  const lines = [
    `${providerLabel(provider)} | ${workspaceName}`,
    "",
  ]

  if (accounts.length === 0) {
    lines.push("Bu workspace uchun akkaunt topilmadi.")
  } else {
    for (const account of accounts) {
      lines.push(`Akkaunt: ${account.name}`)
      lines.push(`Status: ${formatProviderStatus(account.status)}`)
      lines.push(`Yaratilgan: ${account.createdAt.toISOString()}`)
      lines.push(`Ega: ${account.owner?.name?.trim() ? `${account.owner.name} (${account.owner.email})` : account.owner?.email ?? "yo'q"}`)

      for (const extraLine of account.extraLines) {
        lines.push(extraLine)
      }

      if (account.members.length === 0) {
        lines.push("Ulangan xodimlar: yo'q")
      } else {
        lines.push("Ulangan xodimlar:")
        for (const member of account.members) {
          const displayName = member.user.name?.trim() ? `${member.user.name} (${member.user.email})` : member.user.email
          const roleText = member.roleLabel ? `, rol: ${member.roleLabel}` : ""
          const sourceText = member.source === "owner" ? "egasi" : "ulangan"
          lines.push(`- ${displayName} | ${formatPresenceStatus(member.presenceStatus)}${roleText} | ${sourceText}`)
        }
      }

      lines.push("")
    }
  }

  return {
    text: lines.join("\n").trim(),
    replyMarkup: buildWorkspaceKeyboard(provider),
  }
}

async function showHome(config: TelegramMonitoringBotConfig, chatId: string): Promise<void> {
  await sendTelegramBotMessage(config, chatId, buildHomeText(), buildHomeKeyboard())
}

async function editForCallback(
  config: TelegramMonitoringBotConfig,
  chatId: string,
  messageId: number,
  text: string,
  replyMarkup: TelegramInlineKeyboardMarkup
): Promise<void> {
  await editTelegramBotMessage(config, chatId, messageId, text, replyMarkup)
}

async function handleCallback(
  config: TelegramMonitoringBotConfig,
  update: TelegramUpdate
): Promise<void> {
  const callback = update.callback_query
  if (!callback?.message || !callback.data) return

  const chatId = String(callback.message.chat.id)
  if (!isTelegramMonitoringChatAuthorized(chatId, config)) {
    await answerTelegramCallbackQuery(config, callback.id, "Bu chat uchun ruxsat yo'q")
    return
  }

  if (callback.data === HOME_CALLBACK) {
    await answerTelegramCallbackQuery(config, callback.id)
    await editForCallback(config, chatId, callback.message.message_id, buildHomeText(), buildHomeKeyboard())
    return
  }

  if (callback.data.startsWith(PROVIDER_CALLBACK_PREFIX)) {
    const providerCodeValue = callback.data.slice(PROVIDER_CALLBACK_PREFIX.length)
    const provider = providerFromCode(providerCodeValue)
    if (!provider) {
      await answerTelegramCallbackQuery(config, callback.id, "Provider topilmadi")
      return
    }

    const overview = await buildProviderOverview(provider)
    await answerTelegramCallbackQuery(config, callback.id)
    await editForCallback(config, chatId, callback.message.message_id, overview.text, overview.replyMarkup)
    return
  }

  if (callback.data.startsWith(WORKSPACE_CALLBACK_PREFIX)) {
    const payload = callback.data.slice(WORKSPACE_CALLBACK_PREFIX.length)
    const [providerCodeValue, workspaceId] = payload.split("|")
    const provider = providerFromCode(providerCodeValue)
    if (!provider || !workspaceId) {
      await answerTelegramCallbackQuery(config, callback.id, "Workspace topilmadi")
      return
    }

    const detail = await buildWorkspaceDetail(provider, workspaceId)
    await answerTelegramCallbackQuery(config, callback.id)
    await editForCallback(config, chatId, callback.message.message_id, detail.text, detail.replyMarkup)
  }
}

async function handleMessage(config: TelegramMonitoringBotConfig, update: TelegramUpdate): Promise<void> {
  const message = update.message
  if (!message?.text) return

  const chatId = String(message.chat.id)
  if (!isTelegramMonitoringChatAuthorized(chatId, config)) {
    await sendTelegramBotMessage(config, chatId, "Bu botdan foydalanish uchun ruxsat yo'q.")
    return
  }

  // In a group Telegram adds the bot's name to the command: /start@crmfy_bot.
  const normalizedText = message.text.trim().toLowerCase().replace(/@\w+$/, "")
  if (normalizedText === "/start" || normalizedText === "/status" || normalizedText === "status") {
    await showHome(config, chatId)
  }
}

async function processUpdate(config: TelegramMonitoringBotConfig, update: TelegramUpdate): Promise<void> {
  if (update.callback_query) {
    await handleCallback(config, update)
    return
  }

  if (update.message) {
    await handleMessage(config, update)
  }
}

async function pollingLoop(config: TelegramMonitoringBotConfig): Promise<void> {
  while (!pollingStopped) {
    try {
      const updates = await getTelegramBotUpdates(config, nextUpdateOffset)
      for (const update of updates) {
        nextUpdateOffset = update.update_id + 1
        await processUpdate(config, update)
      }
    } catch (error) {
      if (
        (error instanceof DOMException && error.name === "AbortError") ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        logger.debug("[monitoring-bot] polling request aborted; retrying")
        await new Promise((resolve) => setTimeout(resolve, 1000))
        continue
      }

      logger.warn({ err: error, runtime: resolveRuntimeLogContext() }, "[monitoring-bot] polling failed")
      await new Promise((resolve) => setTimeout(resolve, 5000))
    }
  }
}

export function startTelegramMonitoringBot(): void {
  if (pollingStarted) return

  const config = readTelegramMonitoringBotConfig()
  if (!config) {
    logger.info({ runtime: resolveRuntimeLogContext() }, "[monitoring-bot] disabled")
    return
  }

  pollingStarted = true
  pollingStopped = false
  logger.info(
    { chats: config.authorizedChatIds.length, runtime: resolveRuntimeLogContext() },
    "[monitoring-bot] started"
  )
  void pollingLoop(config)
}

export function stopTelegramMonitoringBot(): void {
  pollingStopped = true
  pollingStarted = false
}
